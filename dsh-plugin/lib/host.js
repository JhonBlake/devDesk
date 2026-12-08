import { createRequire as _createRequire } from 'node:module';
import { fileURLToPath as _fileURLToPath } from 'node:url';
import { dirname as _dirname } from 'node:path';
const require = _createRequire(import.meta.url);
const __dirname = _dirname(_fileURLToPath(import.meta.url));
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/devdesk/ideas-data.cjs
var require_ideas_data = __commonJS({
  "src/devdesk/ideas-data.cjs"(exports, module) {
    "use strict";
    var MAX_ITEMS = 5e3;
    var MAX_CONTENT = 1e4;
    var MAX_BYTES = 20 * 1024 * 1024;
    var emptyIdeas = () => ({ version: 1, draft: "", items: [] });
    function validateIdeas(data) {
      if (!data || data.version !== 1 || typeof data.draft !== "string" || data.draft.length > MAX_CONTENT || !Array.isArray(data.items) || data.items.length > MAX_ITEMS) {
        throw new Error("\u7075\u611F\u6570\u636E\u683C\u5F0F\u6216\u5927\u5C0F\u4E0D\u6B63\u786E");
      }
      const ids = /* @__PURE__ */ new Set();
      const validDate = (value) => typeof value === "string" && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
      for (const item of data.items) {
        if (!item || typeof item.id !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(item.id) || ids.has(item.id) || typeof item.content !== "string" || item.content.length > MAX_CONTENT || !validDate(item.createdAt) || !validDate(item.updatedAt) || item.updatedAt < item.createdAt) {
          throw new Error("\u7075\u611F\u6761\u76EE\u683C\u5F0F\u4E0D\u6B63\u786E\uFF0C\u5DF2\u505C\u6B62\u4FDD\u5B58\u4EE5\u4FDD\u62A4\u539F\u6570\u636E");
        }
        ids.add(item.id);
      }
      const result = { version: 1, draft: data.draft, items: data.items.map(({ id, content, createdAt, updatedAt }) => ({ id, content, createdAt, updatedAt })) };
      if (new TextEncoder().encode(JSON.stringify(result)).byteLength > MAX_BYTES) throw new Error("\u7075\u611F\u6587\u4EF6\u8D85\u8FC7 20 MiB\uFF0C\u8BF7\u5148\u5BFC\u51FA\u5E76\u6E05\u7406\u90E8\u5206\u6761\u76EE");
      return result;
    }
    module.exports = { MAX_ITEMS, MAX_CONTENT, MAX_BYTES, emptyIdeas, validateIdeas };
  }
});

// src/runtime.cjs
var require_runtime = __commonJS({
  "src/runtime.cjs"(exports, module) {
    "use strict";
    var fs = __require("node:fs/promises");
    var { constants } = __require("node:fs");
    var path2 = __require("node:path");
    var { createHash: createHash2, randomUUID } = __require("node:crypto");
    var { TextDecoder } = __require("node:util");
    var { addAbortListener } = __require("node:events");
    var { Worker } = __require("node:worker_threads");
    var { emptyIdeas, validateIdeas, MAX_BYTES } = require_ideas_data();
    var allowedActions = Object.freeze([
      "hash",
      "cipher",
      "rsaGenerate",
      "rsa",
      "jwt",
      "password",
      "config",
      "request",
      "time",
      "codec",
      "regex",
      "diff",
      "cron",
      "sql",
      "textBatch",
      "structuralDiff"
    ]);
    var actionSet = new Set(allowedActions);
    var revisionOf = (bytes) => createHash2("sha256").update(bytes).digest("hex");
    var failure = (code, message) => Object.assign(new Error(message), { code });
    var disposedError = () => failure("ERR_RUNTIME_DISPOSED", "Runtime has been disposed");
    var conflict = () => failure("ERR_REVISION_CONFLICT", "\u6570\u636E\u7248\u672C\u51B2\u7A81\uFF0C\u8BF7\u91CD\u65B0\u52A0\u8F7D\u540E\u4FDD\u5B58");
    var tooLarge = () => failure("ERR_STORAGE_SIZE", "\u6570\u636E\u6587\u4EF6\u4E0D\u80FD\u8D85\u8FC7 20 MiB");
    var unsafePath = () => failure("ERR_STORAGE_PATH", "\u5B58\u50A8\u8DEF\u5F84\u4E0D\u80FD\u662F\u7B26\u53F7\u94FE\u63A5\u6216\u975E\u666E\u901A\u6587\u4EF6/\u76EE\u5F55");
    function record(value) {
      return value !== null && typeof value === "object" && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
    }
    function validateNotes(value) {
      if (!record(value) || !record(value.entries)) {
        throw failure("ERR_STORAGE_INVALID", "\u5DE5\u4F5C\u8BB0\u5F55\u5FC5\u987B\u5305\u542B entries \u5BF9\u8C61");
      }
      const entries = {};
      for (const [day, content] of Object.entries(value.entries)) {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
        if (!match || typeof content !== "string") {
          throw failure("ERR_STORAGE_INVALID", "\u5DE5\u4F5C\u8BB0\u5F55\u65E5\u671F\u5FC5\u987B\u4E3A\u771F\u5B9E YYYY-MM-DD\uFF0C\u5185\u5BB9\u5FC5\u987B\u662F\u5B57\u7B26\u4E32");
        }
        const [year, month, date] = match.slice(1).map(Number);
        const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
        const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        if (year < 1 || month < 1 || month > 12 || date < 1 || date > days[month - 1]) {
          throw failure("ERR_STORAGE_INVALID", "\u5DE5\u4F5C\u8BB0\u5F55\u65E5\u671F\u4E0D\u5B58\u5728");
        }
        entries[day] = content;
      }
      return { entries };
    }
    async function lstat(file) {
      try {
        return await fs.lstat(file);
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    }
    async function directory(dir, create = false) {
      const root = path2.parse(dir).root;
      let current = root;
      for (const part of dir.slice(root.length).split(path2.sep).filter(Boolean)) {
        current = path2.join(current, part);
        let stat = await lstat(current);
        if (!stat && create) {
          try {
            await fs.mkdir(current, { mode: 448 });
          } catch (error) {
            if (error.code !== "EEXIST") throw error;
          }
          stat = await lstat(current);
        }
        if (!stat) return false;
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw unsafePath();
      }
      return true;
    }
    async function regularFile(file) {
      const stat = await lstat(file);
      if (stat && (stat.isSymbolicLink() || !stat.isFile())) throw unsafePath();
      return stat;
    }
    var sameFile = (left, right) => left && right && left.dev === right.dev && left.ino === right.ino;
    var sameSnapshot = (left, right) => sameFile(left, right) && left.size === right.size && left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs;
    async function readSnapshot(file, validate, empty) {
      if (!await directory(path2.dirname(file))) return { value: empty(), revision: "missing", bytes: null };
      const initial = await regularFile(file);
      if (!initial) return { value: empty(), revision: "missing", bytes: null };
      if (initial.size > MAX_BYTES) throw tooLarge();
      const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      let bytes;
      try {
        const opened = await handle.stat();
        if (!opened.isFile() || !sameSnapshot(initial, opened)) throw conflict();
        const buffer = Buffer.alloc(opened.size + 1);
        let length = 0;
        while (length < buffer.length) {
          const read = await handle.read(buffer, length, buffer.length - length, length);
          if (!read.bytesRead) break;
          length += read.bytesRead;
        }
        if (length > MAX_BYTES) throw tooLarge();
        if (length !== opened.size || !sameSnapshot(opened, await handle.stat())) throw conflict();
        if (!await directory(path2.dirname(file))) throw conflict();
        if (!sameSnapshot(opened, await regularFile(file))) throw conflict();
        bytes = buffer.subarray(0, length);
      } finally {
        await handle.close();
      }
      let value;
      try {
        value = validate(JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)));
      } catch (cause) {
        throw Object.assign(failure("ERR_STORAGE_INVALID", "\u6570\u636E\u6587\u4EF6\u635F\u574F\u6216\u683C\u5F0F\u4E0D\u6B63\u786E\uFF0C\u672A\u8986\u76D6\u539F\u6587\u4EF6"), { cause });
      }
      return { value, revision: revisionOf(bytes), bytes };
    }
    async function writeTemp(target, bytes) {
      const temp = path2.join(path2.dirname(target), `.${path2.basename(target)}.${randomUUID()}.tmp`);
      const handle = await fs.open(temp, "wx", 384);
      try {
        await handle.writeFile(bytes);
        await handle.sync();
        await handle.close();
        return temp;
      } catch (error) {
        await handle.close().catch(() => {
        });
        await fs.unlink(temp).catch(() => {
        });
        throw error;
      }
    }
    function createRuntime({ dataDir, workerFile = path2.join(__dirname, "devdesk", "core-worker.cjs"), version = "0.1.1" } = {}) {
      if (typeof dataDir !== "string" || !path2.isAbsolute(dataDir)) throw new TypeError("dataDir must be an absolute host path");
      if (typeof workerFile !== "string" || !path2.isAbsolute(workerFile)) throw new TypeError("workerFile must be an absolute host path");
      if (typeof version !== "string") throw new TypeError("version must be a string");
      const storageDir = path2.join(path2.resolve(dataDir), "devdesk");
      const workers = /* @__PURE__ */ new Set();
      const saves = /* @__PURE__ */ new Set();
      let disposed = false;
      let disposing;
      const assertOpen = () => {
        if (disposed) throw disposedError();
      };
      async function run(action, payload = {}, { signal } = {}) {
        assertOpen();
        if (typeof action !== "string" || !actionSet.has(action)) throw failure("ERR_ACTION", "\u672A\u77E5\u5DE5\u5177\u64CD\u4F5C");
        if (!record(payload)) throw failure("ERR_INPUT", "\u5DE5\u5177\u53C2\u6570\u5FC5\u987B\u662F\u5BF9\u8C61");
        if (signal !== void 0 && !(signal instanceof AbortSignal)) throw new TypeError("signal must be an AbortSignal");
        const abortError = () => Object.assign(failure("ABORT_ERR", "\u8BA1\u7B97\u5DF2\u53D6\u6D88"), { name: "AbortError" });
        if (signal?.aborted) throw abortError();
        if (workers.size >= 8) throw failure("ERR_WORKER_LIMIT", "\u6700\u591A\u540C\u65F6\u8FD0\u884C 8 \u4E2A\u8BA1\u7B97\u4EFB\u52A1");
        return new Promise((resolve2, reject) => {
          let worker;
          try {
            worker = new Worker(workerFile, { workerData: { action, payload }, resourceLimits: { maxOldGenerationSizeMb: 512 } });
          } catch (error) {
            reject(error);
            return;
          }
          let timer;
          let abortSubscription;
          let completion;
          const job = {
            finish(error, result) {
              if (completion) return completion;
              clearTimeout(timer);
              abortSubscription?.[Symbol.dispose]();
              completion = (async () => {
                try {
                  await worker.terminate();
                } catch (cause) {
                  error ||= cause;
                } finally {
                  worker.removeAllListeners();
                  workers.delete(job);
                }
                if (error) reject(error);
                else resolve2(result);
              })();
              return completion;
            }
          };
          workers.add(job);
          worker.once("message", (message) => {
            if (!message || typeof message !== "object") return job.finish(failure("ERR_WORKER_PROTOCOL", "\u8BA1\u7B97\u7EBF\u7A0B\u8FD4\u56DE\u65E0\u6548\u6570\u636E"));
            if (Object.hasOwn(message, "error")) return job.finish(failure("ERR_WORKER_ACTION", typeof message.error === "string" ? message.error : "\u8BA1\u7B97\u5931\u8D25"));
            if (!Object.hasOwn(message, "result")) return job.finish(failure("ERR_WORKER_PROTOCOL", "\u8BA1\u7B97\u7EBF\u7A0B\u672A\u8FD4\u56DE\u7ED3\u679C"));
            return job.finish(null, message.result);
          });
          worker.once("messageerror", (error) => job.finish(error));
          worker.once("error", (error) => job.finish(error));
          worker.once("exit", (code) => job.finish(failure("ERR_WORKER_EXIT", `\u8BA1\u7B97\u7EBF\u7A0B\u610F\u5916\u9000\u51FA\uFF08${code}\uFF09`)));
          const timeout = action === "regex" ? 2e3 : 6e4;
          timer = setTimeout(() => job.finish(Object.assign(failure("ERR_TIMEOUT", `\u8BA1\u7B97\u8D85\u65F6\uFF08${timeout} ms\uFF09`), { name: "TimeoutError" })), timeout);
          if (signal) abortSubscription = addAbortListener(signal, () => job.finish(abortError()));
        });
      }
      function store(name2, validate, empty) {
        const file = path2.join(storageDir, `${name2}.json`);
        const backupDir = path2.join(storageDir, "backup");
        const backup = path2.join(backupDir, `${name2}.json`);
        const lock = path2.join(storageDir, `.${name2}.lock`);
        let loadedRevision;
        async function load() {
          assertOpen();
          try {
            const snapshot = await readSnapshot(file, validate, empty);
            assertOpen();
            loadedRevision = snapshot.revision;
            return { value: snapshot.value, revision: snapshot.revision };
          } catch (error) {
            loadedRevision = void 0;
            throw error;
          }
        }
        async function saveNow(input) {
          assertOpen();
          if (!record(input) || typeof input.expectedRevision !== "string") throw failure("ERR_INPUT", "\u4FDD\u5B58\u9700\u8981 value \u548C expectedRevision");
          if (loadedRevision === void 0) throw failure("ERR_LOAD_REQUIRED", "\u8BF7\u5148\u6210\u529F\u52A0\u8F7D\u6570\u636E\u518D\u4FDD\u5B58");
          const expectedRevision = input.expectedRevision;
          if (expectedRevision !== loadedRevision) throw conflict();
          const bytes = Buffer.from(JSON.stringify(validate(input.value)), "utf8");
          if (bytes.length > MAX_BYTES) throw tooLarge();
          const initial = await readSnapshot(file, validate, empty);
          if (initial.revision !== expectedRevision) throw conflict();
          assertOpen();
          await directory(storageDir, true);
          assertOpen();
          let lockHandle;
          let temp;
          let backupTemp;
          try {
            await regularFile(lock);
            try {
              lockHandle = await fs.open(lock, "wx", 384);
            } catch (error) {
              if (error.code === "EEXIST") throw failure("ERR_STORAGE_BUSY", "\u53E6\u4E00\u4FDD\u5B58\u6B63\u5728\u8FDB\u884C\uFF0C\u8BF7\u91CD\u65B0\u52A0\u8F7D\u540E\u91CD\u8BD5");
              throw error;
            }
            const previous = await readSnapshot(file, validate, empty);
            if (previous.revision !== expectedRevision) throw conflict();
            assertOpen();
            if (previous.bytes !== null) {
              await directory(backupDir, true);
              await regularFile(backup);
              backupTemp = await writeTemp(backup, previous.bytes);
            }
            temp = await writeTemp(file, bytes);
            const current = await readSnapshot(file, validate, empty);
            if (current.revision !== expectedRevision) throw conflict();
            if (backupTemp) {
              await directory(backupDir);
              await regularFile(backup);
              assertOpen();
              await fs.rename(backupTemp, backup);
              backupTemp = void 0;
            }
            const finalSnapshot = await readSnapshot(file, validate, empty);
            if (finalSnapshot.revision !== expectedRevision) throw conflict();
            assertOpen();
            await fs.rename(temp, file);
            temp = void 0;
            loadedRevision = revisionOf(bytes);
            return { ok: true, revision: loadedRevision };
          } finally {
            if (temp) await fs.unlink(temp).catch(() => {
            });
            if (backupTemp) await fs.unlink(backupTemp).catch(() => {
            });
            if (lockHandle) {
              try {
                await lockHandle.close();
              } finally {
                await fs.unlink(lock);
              }
            }
          }
        }
        function save(input) {
          const operation = saveNow(input);
          saves.add(operation);
          operation.then(() => saves.delete(operation), () => saves.delete(operation));
          return operation;
        }
        return { load, save };
      }
      const notes = store("notes", validateNotes, () => ({ entries: {} }));
      const ideas = store("ideas", validateIdeas, emptyIdeas);
      function dispose() {
        if (!disposing) {
          disposed = true;
          disposing = Promise.allSettled([
            ...[...workers].map((job) => job.finish(disposedError())),
            ...saves
          ]).then(() => void 0);
        }
        return disposing;
      }
      return Object.freeze({ version, run, loadNotes: notes.load, saveNotes: notes.save, loadIdeas: ideas.load, saveIdeas: ideas.save, dispose });
    }
    module.exports = { createRuntime, allowedActions };
  }
});

// src/host.js
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// node_modules/@deepseek-ai/dsh-home-paths/lib/index.js
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
var DSH_HOME_DIR_NAME = ".dsh";
var DEFAULT_DSH_HOME_DISPLAY = `~/${DSH_HOME_DIR_NAME}`;
var DSH_HOME_ENV = "DSH_HOME";
var AGENTS_HOME_DIR_NAME = ".agents";
var DEFAULT_AGENTS_HOME_DISPLAY = `~/${AGENTS_HOME_DIR_NAME}`;
function defaultDshHome() {
  return join(homedir(), DSH_HOME_DIR_NAME);
}
function expandHomePath(path2) {
  if (path2 === "~") return homedir();
  if (path2.startsWith("~/") || path2.startsWith("~\\")) return join(homedir(), path2.slice(2));
  return path2;
}
function resolveRoot(configured, env, envName, fallback) {
  const fromEnv = env[envName];
  return resolve(expandHomePath(configured ?? (fromEnv !== void 0 && fromEnv.trim().length > 0 ? fromEnv : fallback())));
}
function resolveDshHome(configured, env = process.env) {
  return resolveRoot(configured, env, DSH_HOME_ENV, defaultDshHome);
}

// src/host.js
var import_runtime = __toESM(require_runtime(), 1);
var name = "devdesk";
var inject = ["connection", "webServer"];
var VERSION = "0.1.1";
var assets = Object.freeze({
  page: ["index.html", "text/html; charset=utf-8"],
  "app.js": ["app.js", "text/javascript; charset=utf-8"],
  "app.css": ["app.css", "text/css; charset=utf-8"],
  "json-worker.js": ["json-worker.js", "text/javascript; charset=utf-8"],
  "qr-reader-worker.js": ["qr-reader-worker.js", "text/javascript; charset=utf-8"]
});
var argumentCounts = Object.freeze({ info: 0, run: 2, loadNotes: 0, saveNotes: 1, loadIdeas: 0, saveIdeas: 1 });
var CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; font-src 'self'; worker-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
function apply(ctx, config = {}) {
  if (config.dataDir != null && (typeof config.dataDir !== "string" || !path.isAbsolute(config.dataDir))) throw new Error("DevDesk dataDir must be an absolute parent directory");
  const dataRoot = config.dataDir == null ? path.join(resolveDshHome(), "plugin-data") : path.resolve(config.dataDir);
  const dataDir = path.join(dataRoot, "devdesk");
  const runtime = import_runtime.default.createRuntime({
    dataDir: dataRoot,
    version: VERSION,
    workerFile: fileURLToPath(new URL("./core-worker.cjs", import.meta.url))
  });
  ctx.effect(() => () => runtime.dispose(), "devdesk: workers and storage");
  const info = Object.freeze({
    version: VERSION,
    desktopVersion: "1.0.9",
    platform: process.platform,
    arch: process.arch,
    dataDir,
    storageId: createHash("sha256").update(dataDir).digest("hex").slice(0, 24)
  });
  for (const [route, [file, contentType]] of Object.entries(assets)) {
    ctx.connection.fetch.register({
      path: `/api/devdesk/${route}`,
      methods: ["GET", "HEAD"],
      requestBody: "buffered",
      async fetch(request) {
        return new Response(request.method === "HEAD" ? null : await readFile(new URL(`../web/${file}`, import.meta.url)), {
          headers: {
            "content-type": contentType,
            "cache-control": "no-store",
            "content-security-policy": CSP,
            "x-content-type-options": "nosniff",
            "referrer-policy": "no-referrer",
            "x-frame-options": "SAMEORIGIN"
          }
        });
      }
    });
  }
  const connection = ctx.connection;
  const rpc = Reflect.get(Object.getPrototypeOf(connection), "rpc", connection);
  rpc.handle("/devdesk-rpc", async (method, payload, signal, peer) => {
    const fail = (code, message) => ({ ok: false, error: { code, message, details: {} } });
    if (peer?.principal?.kind !== "owner") return fail("forbidden", "Owner required");
    if (!Object.hasOwn(argumentCounts, method)) return fail("not-found", "Unknown DevDesk method");
    if (!payload || !Array.isArray(payload.args) || payload.args.length !== argumentCounts[method]) return fail("invalid-argument", "Invalid DevDesk arguments");
    try {
      if (Buffer.byteLength(JSON.stringify(payload), "utf8") > 24 * 1024 * 1024) return fail("too-large", "DevDesk RPC exceeds 24 MiB");
      signal?.throwIfAborted();
      let value;
      if (method === "info") value = info;
      else if (method === "run") value = await runtime.run(payload.args[0], payload.args[1], { signal });
      else value = await runtime[method](...payload.args);
      return { ok: true, value };
    } catch (error) {
      return fail(error.code || "devdesk-error", error.message || "DevDesk operation failed");
    }
  });
}
export {
  apply,
  inject,
  name
};
