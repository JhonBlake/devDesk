// DevDesk MCP App server for Qoder. stdio only: no network, no model tools and
// no storage path taken from a request.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const { createRuntime, allowedActions } = require("./lib/runtime.cjs");

const VERSION = "0.1.0";
const DESKTOP_VERSION = "1.0.9";
const RESOURCE_URI = "ui://devdesk/index.html";
// Qoder limits an App tool response to 4 MiB of JSON and an embedded download to 16 MiB.
const MAX_RESULT_BYTES = 4 * 1024 * 1024 - 64 * 1024;
const MAX_EXPORT_BYTES = 12 * 1024 * 1024;
const MAX_REQUEST_BYTES = 64 * 1024 * 1024;
const RESOURCE_MIME = "text/html;profile=mcp-app";
const APP_MIME = "text/html;profile=mcp-app";

function resolveDataRoot() {
  const override = process.env.DEVDESK_DATA_DIR;
  if (override != null && override !== "") {
    if (!path.isAbsolute(override)) throw new Error("DEVDESK_DATA_DIR must be an absolute parent directory");
    return path.resolve(override);
  }
  const configDir = process.env.QODER_CONFIG_DIR || process.env.QODER_HOME;
  return path.join(configDir ? path.resolve(configDir) : path.join(os.homedir(), ".qoder"), "plugin-data");
}

const dataRoot = resolveDataRoot();
const runtime = createRuntime({ dataDir: dataRoot, workerFile: path.join(here, "lib", "core-worker.cjs") });
const dataDir = path.join(dataRoot, "devdesk");
const info = Object.freeze({
  version: VERSION, desktopVersion: DESKTOP_VERSION, hostPlatform: process.platform, arch: process.arch,
  dataDir, storageId: createHash("sha256").update(dataDir).digest("hex").slice(0, 24), maxExportBytes: MAX_EXPORT_BYTES,
});

const emptySchema = { type: "object", properties: {}, additionalProperties: false };
const saveSchema = {
  type: "object", required: ["value", "expectedRevision"], additionalProperties: false,
  properties: { value: { type: "object" }, expectedRevision: { type: "string" } },
};
const actionEnum = [...allowedActions];
const entryMeta = {
  ui: { resourceUri: RESOURCE_URI, visibility: ["app"] },
  "qoder/ui": { entrypoints: [{ type: "global" }, { type: "thread" }] },
};
const appOnly = { ui: { visibility: ["app"] } };
const tools = [
  { name: "open_devdesk", title: "开发工具箱",
    description: "Open the DevDesk developer toolbox as an app. Read-only: it returns where this plugin stores records.",
    inputSchema: emptySchema, annotations: { readOnlyHint: true }, _meta: entryMeta },
  { name: "devdesk_run", title: "Run a DevDesk calculation",
    description: "Run one offline DevDesk calculation (hash, cipher, JWT, SQL formatting, cron, and similar) for the app page.",
    inputSchema: { type: "object", required: ["action", "payload"], additionalProperties: false,
      properties: { action: { type: "string", enum: actionEnum }, payload: { type: "object" } } },
    annotations: { readOnlyHint: true, idempotentHint: true }, _meta: appOnly },
  { name: "devdesk_notes_load", title: "Read work notes", description: "Read the work notes and their revision for the app page.",
    inputSchema: emptySchema, annotations: { readOnlyHint: true }, _meta: appOnly },
  { name: "devdesk_notes_save", title: "Save work notes", description: "Save work notes for the app page; rejected when the records changed since they were read.",
    inputSchema: saveSchema, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, _meta: appOnly },
  { name: "devdesk_ideas_load", title: "Read ideas", description: "Read the ideas and drafts and their revision for the app page.",
    inputSchema: emptySchema, annotations: { readOnlyHint: true }, _meta: appOnly },
  { name: "devdesk_ideas_save", title: "Save ideas", description: "Save ideas and drafts for the app page; rejected when the records changed since they were read.",
    inputSchema: saveSchema, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, _meta: appOnly },
];

let offersApps = false;
let icon;
try {
  const image = await readFile(path.join(here, "assets", "icon.png"));
  icon = [{ src: `data:image/png;base64,${image.toString("base64")}`, mimeType: "image/png", sizes: ["any"] }];
} catch {
  // The app still opens; Qoder falls back to its default icon.
}
const listedTools = () => tools.filter(tool => offersApps || tool.name !== "open_devdesk")
  .map(tool => icon && tool._meta["qoder/ui"] ? { ...tool, icons: icon } : tool);

let page;
async function readPage() {
  page ??= await (async () => {
    const [shell, script, style] = await Promise.all([
      readFile(path.join(here, "web", "shell.html"), "utf8"),
      readFile(path.join(here, "web", "app.js"), "utf8"),
      readFile(path.join(here, "web", "app.css"), "utf8"),
    ]);
    // The page has no base URL inside Qoder: styles, scripts and workers are all inline.
    return shell.replace("/* APP_STYLE */", () => style)
      .replace("/* APP_SCRIPT */", () => script.replaceAll("</script", "<\\/script"));
  })();
  return page;
}

const entry = () => ({
  // The call wrapper adds content and structuredContent around this value.
  info,
});
const record = value => value !== null && typeof value === "object" && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

async function call(name, args, signal) {
  if (name === "open_devdesk") return entry();
  if (name === "devdesk_run") {
    if (!record(args.payload)) throw Object.assign(new Error("工具参数必须是对象"), { code: "ERR_INPUT" });
    return { result: await runtime.run(args.action, args.payload, { signal }) };
  }
  if (name === "devdesk_notes_load") return runtime.loadNotes();
  if (name === "devdesk_notes_save") return runtime.saveNotes(args);
  if (name === "devdesk_ideas_load") return runtime.loadIdeas();
  if (name === "devdesk_ideas_save") return runtime.saveIdeas(args);
  throw Object.assign(new Error(`Unknown DevDesk tool: ${name}`), { code: "ERR_TOOL" });
}

const reply = message => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const inFlight = new Map();
let nextCall = 0;

async function handle(request) {
  if (!request || request.jsonrpc !== "2.0" || typeof request.method !== "string") throw Object.assign(new Error("Invalid request"), { invalid: true });
  if (request.id === undefined) {
    if (request.method === "notifications/cancelled") inFlight.get(request.params?.requestId)?.abort();
    return;
  }
  if (typeof request.id !== "string" && typeof request.id !== "number") throw Object.assign(new Error("Invalid request identifier"), { invalid: true });
  const { id, method, params = {} } = request;
  const fail = (code, message) => reply({ id, error: { code, message } });
  if (!params || typeof params !== "object" || Array.isArray(params)) return fail(-32602, "Parameters must be an object");
  switch (method) {
    case "initialize": {
      const mimeTypes = params.capabilities?.extensions?.["io.modelcontextprotocol/ui"]?.mimeTypes;
      offersApps = Array.isArray(mimeTypes) && mimeTypes.includes(APP_MIME);
      const known = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"];
      return reply({ id, result: {
        protocolVersion: known.includes(params.protocolVersion) ? params.protocolVersion : "2025-11-25",
        capabilities: { tools: {}, resources: {} }, serverInfo: { name: "devdesk", version: VERSION },
      } });
    }
    case "ping": return reply({ id, result: {} });
    case "tools/list": return reply({ id, result: { tools: listedTools() } });
    case "resources/list": return reply({ id, result: { resources: [{ uri: RESOURCE_URI, name: "DevDesk", mimeType: RESOURCE_MIME }] } });
    case "resources/read": {
      if (params.uri !== RESOURCE_URI) return fail(-32602, "Resource not found");
      return reply({ id, result: { contents: [{ uri: RESOURCE_URI, mimeType: RESOURCE_MIME, text: await readPage(),
        _meta: { "qoder/ui": { availableDisplayModes: ["fullscreen"], preferredDisplayMode: "fullscreen" } } }] } });
    }
    case "tools/call": {
      const args = params.arguments ?? {};
      const name = params.name;
      const tool = tools.find(item => item.name === name && (offersApps || item.name !== "open_devdesk"));
      if (!tool) return reply({ id, result: { isError: true, content: [{ type: "text", text: `Unknown DevDesk tool: ${name}` }], structuredContent: { code: "ERR_TOOL", message: `Unknown DevDesk tool: ${name}` } } });
      if (!record(args)) return fail(-32602, "Tool arguments must be an object");
      const key = ++nextCall;
      const controller = new AbortController();
      inFlight.set(key, controller);
      try {
        const value = await call(name, args, controller.signal);
        const result = { content: [], structuredContent: value };
        if (Buffer.byteLength(JSON.stringify(result), "utf8") > MAX_RESULT_BYTES) {
          throw Object.assign(new Error("结果超过 Qoder 单次响应上限（约 4 MiB），请减小输入后重试"), { code: "ERR_RESULT_SIZE" });
        }
        return reply({ id, result });
      } catch (error) {
        const known = typeof error?.code === "string" && /^ERR_[A-Z_]+$/.test(error.code);
        const message = known ? error.message : "DevDesk 插件服务操作失败";
        return reply({ id, result: { isError: true, content: [{ type: "text", text: message }],
          structuredContent: { code: known ? error.code : "ERR_DEVDESK", message } } });
      } finally { inFlight.delete(key); }
    }
    default: return fail(-32601, "Method not supported");
  }
}

// stdio carries line-delimited JSON. An oversized line is answered and skipped
// instead of ending the session for every open page.
let buffer = Buffer.alloc(0);
let skipping = false;
process.stdin.on("data", chunk => {
  buffer = Buffer.concat([buffer, chunk]);
  let end;
  while ((end = buffer.indexOf(10)) !== -1) {
    const line = buffer.subarray(0, end);
    buffer = buffer.subarray(end + 1);
    if (skipping) {
      skipping = false;
      reply({ id: null, error: { code: -32600, message: "Request exceeds the DevDesk size budget" } });
      continue;
    }
    if (line.length > MAX_REQUEST_BYTES) {
      reply({ id: null, error: { code: -32600, message: "Request exceeds the DevDesk size budget" } });
      continue;
    }
    if (!line.toString("utf8").trim()) continue;
    let request;
    try { request = JSON.parse(line.toString("utf8")); }
    catch { reply({ id: null, error: { code: -32700, message: "Invalid JSON" } }); continue; }
    handle(request).catch(error => {
      reply(error?.invalid
        ? { id: null, error: { code: -32600, message: error.message } }
        : { id: request.id ?? null, error: { code: -32603, message: "Internal error" } });
    });
  }
  if (buffer.length > MAX_REQUEST_BYTES) { buffer = Buffer.alloc(0); skipping = true; }
});
process.stdin.on("end", () => { void runtime.dispose().finally(() => process.exit(0)); });
