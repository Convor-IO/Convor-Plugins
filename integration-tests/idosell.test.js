const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const { buildIdosellAddonHtml } = require("../idosell/build-addon.cjs");
const { classifyLoaders } = require("./live/idosell.cjs");

const KEY = `convor_wpk_${"0123456789abcdef".repeat(4)}`;
const VERIFICATION = "Abcd-1234_xyz";
const HOST = "shop.example.test";
const CDN = "https://cdn.convor.io/widget.js";
const FILENAME = "convor-idosell-addon.html";
const CLI = join(__dirname, "../idosell/build-addon.cjs");
const LIVE = join(__dirname, "live/idosell.cjs");

function run(file, args, cwd, env) {
  const result = spawnSync(process.execPath, [file, ...args], {
    cwd,
    env,
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.ifError(result.error);
  return result;
}

function workDir(t) {
  const root = join(__dirname, "../.artifacts");
  mkdirSync(root, { recursive: true });
  const directory = mkdtempSync(join(root, "idosell-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function runGuardedFile(html, url, scripts = []) {
  const script = /<script>\s*([\s\S]+?)\s*<\/script>\s*$/.exec(html);
  assert.ok(script, "Expected one executable inline script in the HTML file");
  assert.doesNotMatch(script[1], /<\/?script\b/i);
  const loads = [];
  runInNewContext(
    script[1],
    {
      location: new URL(url),
      window: {},
      document: {
        scripts,
        createElement(tag) {
          assert.equal(tag, "script");
          return { dataset: {} };
        },
        head: {
          append(element) {
            loads.push({
              src: element.src,
              key: element.dataset.key,
              async: element.async,
            });
          },
        },
      },
    },
    { timeout: 1000 },
  );
  return loads;
}

test("the CLI requires a hostname and no verification marker without a challenge", (t) => {
  const directory = workDir(t);
  assert.notEqual(run(CLI, ["--widget-key", KEY], directory).status, 0);
  assert.equal(existsSync(join(directory, FILENAME)), false);
  const cli = run(CLI, ["--widget-key", KEY, "--hostname", HOST], directory);
  assert.equal(cli.status, 0, cli.stderr);
  const html = readFileSync(join(directory, FILENAME), "utf8");
  assert.doesNotMatch(html, /data-convor-verification/);
  assert.deepEqual(runGuardedFile(html, `https://${HOST}/`), [
    { src: CDN, key: KEY, async: true },
  ]);
});

test("the guarded upload requests the canonical async loader only on the exact hostname", (t) => {
  const directory = workDir(t);
  const cli = run(
    CLI,
    [
      "--widget-key",
      KEY,
      "--hostname",
      HOST.toUpperCase(),
      "--verification",
      VERIFICATION,
      "--output",
      "protected.html",
    ],
    directory,
  );
  assert.equal(cli.status, 0, cli.stderr);
  const html = readFileSync(join(directory, "protected.html"), "utf8");
  assert.ok(
    html.includes(
      `<script type="application/json" data-key="${KEY}" data-convor-verification="${VERIFICATION}">`,
    ),
  );
  for (const url of [`https://${HOST}/`, `https://${HOST}/product?ref=store`]) {
    assert.deepEqual(runGuardedFile(html, url), [
      {
        src: CDN,
        key: KEY,
        async: true,
      },
    ]);
  }
  for (const hostname of [
    "example.test",
    `www.${HOST}`,
    `${HOST}.other.test`,
    `another-${HOST}`,
    `${HOST}.`,
  ]) {
    assert.deepEqual(runGuardedFile(html, `https://${hostname}/`), []);
  }
  assert.deepEqual(
    runGuardedFile(html, `https://${HOST}/`, [{ src: `${CDN}?v=2#existing` }]),
    [],
  );
});

test("invalid inputs cannot produce HTML or inject extra markup", () => {
  for (const key of [
    undefined,
    "",
    "YOUR_WIDGET_KEY",
    KEY.slice(0, -1),
    `${KEY}a`,
    `${KEY}\n`,
    `convor_wpk_${"X".repeat(64)}`,
    `${KEY}" onload="alert(1)`,
  ]) {
    assert.throws(() => buildIdosellAddonHtml(key));
  }
  for (const hostname of [
    "",
    "localhost",
    "127.0.0.1",
    `*.${HOST}`,
    `https://${HOST}`,
    `${HOST}:443`,
    `${HOST}/foo`,
    `${HOST}@other.test`,
    `${HOST}.`,
    `${HOST}</script>`,
  ]) {
    assert.throws(() => buildIdosellAddonHtml(KEY, { hostname }), /hostname/i);
  }
  for (const verification of [
    null,
    [VERIFICATION],
    "",
    "tooFew",
    `<script>`,
    "a".repeat(193),
  ]) {
    assert.throws(
      () => buildIdosellAddonHtml(KEY, { verification }),
      /verification/i,
    );
  }
});

test("the CLI reports invalid arguments and never replaces an existing artifact", (t) => {
  const directory = workDir(t);
  const valid = ["--widget-key", KEY, "--hostname", HOST, "--output", FILENAME];
  assert.equal(run(CLI, valid, directory).status, 0);
  const output = join(directory, FILENAME);
  const before = readFileSync(output, "utf8");
  const otherKey = `convor_wpk_${"f".repeat(64)}`;
  assert.notEqual(
    run(
      CLI,
      ["--widget-key", otherKey, "--hostname", HOST, "--output", FILENAME],
      directory,
    ).status,
    0,
  );
  assert.equal(readFileSync(output, "utf8"), before);

  const malformed = "not-a-public-key";
  for (const args of [
    ["--widget-key", malformed, "--output", "unexpected.html"],
    ["--widget-key", KEY, "--output", "wrong.zip"],
    ["--widget-key", KEY, "--output"],
    ["--widget-key", KEY, "--output", FILENAME, "--output", "unexpected.html"],
    ["--widget-key", KEY, "--widget-key", otherKey],
    ["--widget-key", KEY, "--hostname", `*.${HOST}`],
    ["--widget-key", KEY, "--verification", "<script>"],
    ["--widget-key", KEY, "--unknown", malformed],
  ]) {
    const result = run(CLI, args, directory);
    assert.notEqual(result.status, 0, result.stdout);
    assert.doesNotMatch(result.stderr, /not-a-public-key/);
  }
  assert.equal(existsSync(join(directory, "unexpected.html")), false);
  assert.equal(existsSync(join(directory, "wrong.zip")), false);
});

test("the live runner requires an explicit mode and rejects targets other than the demo root", (t) => {
  const directory = workDir(t);
  for (const args of [[], ["--help"]]) {
    const result = run(LIVE, args, directory, {});
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /--run-headed/);
  }
  assert.notEqual(run(LIVE, ["--run", "--headed"], directory, {}).status, 0);
  for (const url of [
    "https://example.test/",
    "https://demo42.yourtechnicaldomain.com/product",
    "https://demo42.yourtechnicaldomain.com/product/..",
    "https://demo42.yourtechnicaldomain.com/?query=1",
    "https://demo42.yourtechnicaldomain.com:443/",
  ]) {
    const result = run(LIVE, ["--run"], directory, {
      IDOSELL_QA_STORE_URL: url,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /demo root/i);
  }
});

test("the live runner verifies the actual site loader independently of the HTML file format", () => {
  const loader = { src: CDN, async: true, key: KEY };
  assert.equal(classifyLoaders([loader], KEY), "matching");
  assert.equal(
    classifyLoaders([{ ...loader, key: undefined }], KEY),
    "different-site",
  );
  assert.equal(
    classifyLoaders([{ ...loader, async: false }], KEY),
    "not-async",
  );
  assert.equal(
    classifyLoaders([loader, { ...loader, src: `${CDN}?v=2#existing` }], KEY),
    "multiple",
  );
  assert.equal(
    classifyLoaders(
      [{ ...loader, src: "https://other.example.test/widget.js" }],
      KEY,
    ),
    "not-observed",
  );
});
