const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { mkdir, mkdtemp, rm } = require("node:fs/promises");
const { join, resolve } = require("node:path");

const API = "https://api.convor.io";
const DASHBOARD = "https://dashboard.convor.io";
const QA_ORG = "convor-idosell-qa";
const VAULT_ITEM = "Convor — IdoSell Demo QA — production";
const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const WIDGET_KEY = /^convor_wpk_[a-f0-9]{64}$/;
const WIDGET_LOADER = "https://cdn.convor.io/widget.js";
const ARTIFACTS = join(__dirname, "../../.artifacts");

class CheckError extends Error {}

function getStore() {
  const raw = process.env.IDOSELL_QA_STORE_URL ?? "";
  if (
    !/^https:\/\/demo\d+(?:-[a-z\d]+)*\.yourtechnicaldomain\.com\/?$/.test(raw)
  ) {
    throw new CheckError(
      "Set IDOSELL_QA_STORE_URL to the authorized HTTPS IdoSell demo root.",
    );
  }
  return new URL(raw);
}

function credentials() {
  try {
    const raw = execFileSync("bw", ["get", "item", VAULT_ITEM], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 10_000,
    });
    const { name, login } = JSON.parse(raw);
    if (name === VAULT_ITEM && login?.username && login.password) {
      return { email: login.username, password: login.password };
    }
  } catch {
    // Never print or persist vault output.
  }
  throw new CheckError(
    "Unlock Vaultwarden and check the IdoSell QA login item.",
  );
}

async function api(path, headers = {}, body) {
  const method = body === undefined ? "GET" : "POST";
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Origin: DASHBOARD,
      ...headers,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const route = path.replace(
      /[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}/gi,
      ":id",
    );
    throw new CheckError(
      `Convor API ${method} ${route}: HTTP ${response.status}`,
    );
  }
  return response.json();
}

async function qaSite(hostname) {
  const { token } = await api("/api/auth/signin", {}, credentials());
  if (typeof token !== "string" || !token) {
    throw new CheckError("Could not sign in to Convor QA.");
  }
  const auth = { Authorization: `Bearer ${token}` };
  const { data } = await api("/api/organizations", auth);
  const org = data.find(
    (row) =>
      row.slug === QA_ORG && row.role === "admin" && row.status === "active",
  );
  if (!org || !UUID.test(org.id)) {
    throw new CheckError("No active IdoSell QA organization.");
  }
  const orgHeaders = { ...auth, "X-Organization-Id": org.id };
  const { projects } = await api("/api/projects", orgHeaders);
  const sites = projects.filter((row) => row.primaryDomain === hostname);
  if (sites.length !== 1 || !UUID.test(sites[0].id)) {
    throw new CheckError("Expected one Convor QA site for this demo hostname.");
  }
  const siteId = sites[0].id;
  const headers = { ...orgHeaders, "X-Project-Id": siteId };
  const { project, domains } = await api(`/api/projects/${siteId}`, headers);
  if (
    project.id !== siteId ||
    project.orgId !== org.id ||
    project.status !== "active" ||
    project.domainPolicy !== "allowlist" ||
    !WIDGET_KEY.test(project.widgetPublicKey) ||
    domains.length !== 1 ||
    domains[0].hostname !== hostname ||
    domains[0].matchType !== "exact"
  ) {
    throw new CheckError(
      "The Convor QA site must allow only this exact demo hostname.",
    );
  }
  return {
    headers,
    widgetPublicKey: project.widgetPublicKey,
  };
}

function classifyLoaders(scripts, key) {
  const loaders = scripts.filter(
    ({ src }) => src.split(/[?#]/, 1)[0] === WIDGET_LOADER,
  );
  if (loaders.length === 0) return "not-observed";
  if (loaders.length !== 1) return "multiple";
  if (loaders[0].key !== key) return "different-site";
  return loaders[0].async ? "matching" : "not-async";
}

function waitForPost(page, path) {
  return page
    .waitForResponse(
      (response) =>
        path.test(response.url()) &&
        response.request().method() === "POST" &&
        response.status() === 201,
      { timeout: 45_000 },
    )
    .catch(() => null);
}

async function checkStore(
  browser,
  store,
  site,
  viewport,
  kind,
  expect,
  inspect,
) {
  const context = await browser.newContext({ ...viewport, locale: "pl-PL" });
  let step = "open the storefront root";
  try {
    const page = await context.newPage();
    let status;
    page.on("response", (response) => {
      if (
        response.url() === store.href &&
        response.request().isNavigationRequest()
      ) {
        status = response.status();
      }
    });
    const response = await page
      .goto(store.href, { waitUntil: "domcontentloaded", timeout: 30_000 })
      .catch(() => undefined);
    if (!response?.ok() || page.url() !== store.href) {
      const code = response?.status() ?? status;
      throw new CheckError(
        `IdoSell ${kind}: the demo root was not served${code ? ` (HTTP ${code})` : ""}.`,
      );
    }
    step = "handle the demo cookie prompt";
    const cookieDialog = page.locator("#iai_cookie");
    await cookieDialog
      .waitFor({ state: "visible", timeout: 3500 })
      .catch(() => {});
    if (await cookieDialog.isVisible()) {
      await cookieDialog.locator("#acceptAll").click({ timeout: 5000 });
      await cookieDialog.waitFor({ state: "hidden", timeout: 8000 });
    }

    step = "verify the installed loader";
    const launcher = page.getByRole("button", {
      name: /^(Otwórz czat|Open chat)$/i,
    });
    await expect(launcher)
      .toHaveCount(1, { timeout: 15_000 })
      .catch(() => {});
    const scripts = await page.evaluate(
      (src) =>
        [...document.scripts]
          .filter((script) => script.src.split(/[?#]/, 1)[0] === src)
          .map((script) => ({
            src: script.src,
            async: script.async,
            key: script.dataset.key,
          })),
      WIDGET_LOADER,
    );
    const loader = classifyLoaders(scripts, site.widgetPublicKey);
    if (page.url() !== store.href) {
      throw new CheckError(`IdoSell ${kind}: the browser left the demo root.`);
    }
    const count = await launcher.count();
    if (inspect) {
      console.log(
        `IdoSell ${kind}: loader=${loader}; launchers=${count}; CMS not checked.`,
      );
    }
    if (loader !== "matching" || count !== 1) {
      throw new CheckError(
        `IdoSell ${kind}: loader=${loader}; launchers=${count}. Expected one async loader and one chat launcher for the QA site.`,
      );
    }
    if (inspect) return;

    step = "open a chat scoped to the QA site";
    const conversation = waitForPost(
      page,
      /^https:\/\/api\.convor\.io\/api\/conversations$/,
    );
    await launcher.click({ timeout: 10_000 });
    step = "send and confirm the synthetic visitor message";
    const frame = page.frameLocator(".convor-frame-wrapper iframe");
    const start = frame
      .getByRole("button", {
        name: /^(Napisz do nas|Send us a message|Start a conversation)/i,
      })
      .first();
    const editor = frame.getByRole("textbox", {
      name: /^(Pole wiadomości|Message input)$/i,
    });
    await expect(start.or(editor).first()).toBeVisible({ timeout: 15_000 });
    if (await start.isVisible()) await start.click({ timeout: 5000 });
    const marker = randomUUID().slice(0, 8);
    const inbound = `IdoSell QA ${kind} ${marker}: wiadomość ze sklepu.`;
    const reply = `IdoSell QA ${kind} ${marker}: odpowiedź operatora.`;
    await editor.fill(inbound, { timeout: 5000 });
    const send = frame.getByRole("button", {
      name: /^(Wyślij wiadomość|Send message)$/i,
    });
    await expect(send).toBeEnabled();
    if (page.url() !== store.href) {
      throw new CheckError(`IdoSell ${kind}: the browser left the demo root.`);
    }
    const sent = waitForPost(
      page,
      /^https:\/\/api\.convor\.io\/api\/conversations\/[a-f\d-]{36}\/messages$/i,
    );
    if (viewport.hasTouch) await send.tap({ timeout: 5000 });
    else await editor.press("Enter", { timeout: 5000 });
    const [shell, visitorMessage] = await Promise.all([conversation, sent]);
    if (!shell) throw new CheckError(`IdoSell ${kind}: no chat was created.`);
    const { id, organizationId, projectId } = await shell.json();
    if (
      !UUID.test(id) ||
      organizationId !== site.headers["X-Organization-Id"] ||
      projectId !== site.headers["X-Project-Id"]
    ) {
      throw new CheckError(
        `IdoSell ${kind}: the chat is not scoped to the QA site.`,
      );
    }
    const path = `/api/conversations/${id}/messages`;
    if (visitorMessage?.url() !== `${API}${path}`) {
      throw new CheckError(
        `IdoSell ${kind}: the visitor message did not reach Convor.`,
      );
    }
    const { data } = await api(path, site.headers);
    if (
      !data.some(
        (row) => row.senderType === "visitor" && row.content === inbound,
      )
    ) {
      throw new CheckError(
        `IdoSell ${kind}: the visitor message is missing from the QA inbox.`,
      );
    }

    step = "send the operator reply and confirm it in the widget";
    const operator = await api(path, site.headers, {
      content: reply,
      senderType: "operator",
      type: "text",
    });
    if (operator.senderType !== "operator") {
      throw new CheckError(`IdoSell ${kind}: unexpected reply sender.`);
    }
    await expect(
      frame
        .getByTestId("widget-message-list")
        .getByText(reply, { exact: true }),
    ).toBeVisible({ timeout: 25_000 });
    if (page.url() !== store.href) {
      throw new CheckError(`IdoSell ${kind}: the browser left the demo root.`);
    }
    console.log(
      `IdoSell ${kind}: matching loader and two-way chat on the demo root.`,
    );
  } catch (error) {
    if (error instanceof CheckError) throw error;
    throw new CheckError(`IdoSell ${kind}: failed to ${step}.`);
  } finally {
    await context.close();
  }
}

async function main(args) {
  if (args.length === 0 || (args.length === 1 && args[0] === "--help")) {
    console.log(
      "Authorized IdoSell demo only. Set IDOSELL_QA_STORE_URL and unlock Vaultwarden.\n" +
        "Use --inspect to check the storefront without sending messages.\n" +
        "Use --run for headless two-way chat or --run-headed to open a visible window.",
    );
    return;
  }
  if (
    args.length !== 1 ||
    !["--inspect", "--run", "--run-headed"].includes(args[0])
  ) {
    throw new CheckError("Choose one mode: --inspect, --run or --run-headed.");
  }
  const store = getStore();
  // Playwright's debug mode can force a visible window.
  process.env.PWDEBUG = "0";
  const { chromium, devices, expect } = require("@playwright/test");
  const site = await qaSite(store.hostname);
  const artifacts = resolve(process.env.IDOSELL_QA_ARTIFACTS_DIR || ARTIFACTS);
  await mkdir(artifacts, { recursive: true });
  const scratch = await mkdtemp(join(artifacts, "i-"));
  process.env.TMPDIR = scratch;
  const { BW_SESSION: _vaultSession, ...browserEnv } = process.env;
  let browser;
  try {
    try {
      const executablePath = process.env.IDOSELL_QA_CHROME;
      browser = await chromium.launch({
        ...(executablePath ? { executablePath } : {}),
        headless: args[0] !== "--run-headed",
        env: browserEnv,
      });
    } catch {
      throw new CheckError(
        "Could not start Chromium. Install Playwright's browser or set IDOSELL_QA_CHROME.",
      );
    }
    for (const [kind, viewport] of [
      ["desktop", { viewport: { width: 1366, height: 900 } }],
      ["mobile", devices["Pixel 7"]],
    ]) {
      try {
        await checkStore(
          browser,
          store,
          site,
          viewport,
          kind,
          expect,
          args[0] === "--inspect",
        );
      } catch (error) {
        if (!(error instanceof CheckError)) throw error;
        console.error(error.message);
        process.exitCode = 1;
      }
    }
  } finally {
    try {
      await browser?.close();
    } finally {
      await rm(scratch, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    const message =
      error instanceof CheckError
        ? error.message
        : "The live check could not complete.";
    console.error(`IdoSell live: ${message}`);
    process.exitCode = 1;
  });
}

module.exports = { classifyLoaders };
