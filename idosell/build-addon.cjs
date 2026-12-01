#!/usr/bin/env node

const { writeFileSync } = require("node:fs");
const { extname, resolve } = require("node:path");
const { domainToASCII } = require("node:url");
const { parseArgs } = require("node:util");

const WIDGET_CDN = "https://cdn.convor.io/widget.js";
const KEY_FORMAT = /^convor_wpk_[a-f0-9]{64}$/;
const VERIFICATION_FORMAT = /^[a-zA-Z0-9_-]{8,192}$/;
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DEFAULT_FILE = "convor-idosell-addon.html";

function parseHostname(value) {
  const hostname = typeof value === "string" ? value.toLowerCase() : "";
  const labels = hostname.split(".");
  if (
    hostname.length > 253 ||
    labels.length < 2 ||
    !labels.every((label) => DNS_LABEL.test(label)) ||
    !/[a-z]/.test(labels.at(-1)) ||
    domainToASCII(hostname) !== hostname
  ) {
    throw new Error(
      "Use one exact storefront hostname, without a URL, port, or wildcard.",
    );
  }
  return hostname;
}

function buildIdosellAddonHtml(widgetKey, { hostname, verification } = {}) {
  if (typeof widgetKey !== "string" || !KEY_FORMAT.test(widgetKey)) {
    throw new Error(
      "Use the public data-key from your site's embed code in Convor.",
    );
  }
  if (
    verification !== undefined &&
    (typeof verification !== "string" ||
      !VERIFICATION_FORMAT.test(verification))
  ) {
    throw new Error("Copy the verification value from the Convor embed code.");
  }

  if (hostname === undefined) {
    const challenge =
      verification === undefined
        ? ""
        : ` data-convor-verification="${verification}"`;
    return `<script src="${WIDGET_CDN}" data-key="${widgetKey}"${challenge} async></script>\n`;
  }

  const allowedHost = parseHostname(hostname);
  const challenge =
    verification === undefined
      ? ""
      : `\n  script.setAttribute("data-convor-verification", "${verification}");`;
  return `<script>
(() => {
  if (location.hostname !== "${allowedHost}") return;
  const script = document.createElement("script");
  script.src = "${WIDGET_CDN}";
  script.setAttribute("data-key", "${widgetKey}");${challenge}
  script.setAttribute("async", "");
  document.head.appendChild(script);
})();
</script>\n`;
}

function cli(args) {
  let tokens;
  try {
    ({ tokens } = parseArgs({
      args,
      tokens: true,
      options: {
        help: { type: "boolean", short: "h" },
        "widget-key": { type: "string" },
        hostname: { type: "string" },
        verification: { type: "string" },
        output: { type: "string" },
      },
    }));
  } catch {
    throw new Error("Invalid arguments. Run with --help for usage.");
  }
  const values = new Map();
  for (const token of tokens) {
    if (values.has(token.name)) {
      throw new Error(`Pass --${token.name} only once.`);
    }
    values.set(token.name, token.value);
  }
  if (values.has("help")) {
    console.log(
      [
        "Build an HTML file for IdoSell's HTML/JS add-on editor.",
        "Usage: node idosell/build-addon.cjs --widget-key <public-key>",
        "       [--hostname <exact-store-hostname>] [--verification <value>]",
        `       [--output ${DEFAULT_FILE}]`,
      ].join("\n"),
    );
    return;
  }

  const html = buildIdosellAddonHtml(values.get("widget-key"), {
    hostname: values.get("hostname"),
    verification: values.get("verification"),
  });
  const output = resolve(values.get("output") ?? DEFAULT_FILE);
  if (extname(output).toLowerCase() !== ".html") {
    throw new Error("Choose an .html output file for the IdoSell HTML add-on.");
  }
  try {
    writeFileSync(output, html, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if (error.code === "EEXIST") {
      throw new Error(
        "The output file already exists. Choose another filename.",
      );
    }
    throw new Error(
      "Could not write the HTML file. Check the output directory.",
    );
  }
  console.log(`Created ${output}`);
}

if (require.main === module) {
  try {
    cli(process.argv.slice(2));
  } catch (error) {
    console.error(`IdoSell add-on: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { buildIdosellAddonHtml };
