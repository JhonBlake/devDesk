'use strict';

const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { TextDecoder } = require('node:util');
const { addAbortListener } = require('node:events');
const { Worker } = require('node:worker_threads');
const { emptyIdeas, validateIdeas, MAX_BYTES } = require('./devdesk/ideas-data.cjs');

const allowedActions = Object.freeze([
  'hash', 'cipher', 'rsaGenerate', 'rsa', 'jwt', 'password', 'config', 'request',
  'time', 'codec', 'regex', 'diff', 'cron', 'sql', 'textBatch', 'structuralDiff'
]);
const actionSet = new Set(allowedActions);
const revisionOf = bytes => createHash('sha256').update(bytes).digest('hex');
const failure = (code, message) => Object.assign(new Error(message), { code });
const disposedError = () => failure('ERR_RUNTIME_DISPOSED', 'Runtime has been disposed');
const conflict = () => failure('ERR_REVISION_CONFLICT', '数据版本冲突，请重新加载后保存');
const tooLarge = () => failure('ERR_STORAGE_SIZE', '数据文件不能超过 20 MiB');
const unsafePath = () => failure('ERR_STORAGE_PATH', '存储路径不能是符号链接或非普通文件/目录');

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function validateNotes(value) {
  if (!record(value) || !record(value.entries)) {
    throw failure('ERR_STORAGE_INVALID', '工作记录必须包含 entries 对象');
  }
  const entries = {};
  for (const [day, content] of Object.entries(value.entries)) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
    if (!match || typeof content !== 'string') {
      throw failure('ERR_STORAGE_INVALID', '工作记录日期必须为真实 YYYY-MM-DD，内容必须是字符串');
    }
    const [year, month, date] = match.slice(1).map(Number);
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (year < 1 || month < 1 || month > 12 || date < 1 || date > days[month - 1]) {
      throw failure('ERR_STORAGE_INVALID', '工作记录日期不存在');
    }
    entries[day] = content;
  }
  return { entries };
}

async function lstat(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

// Check every ancestor, including host-supplied dataDir: lstat also rejects
// Windows junctions. No mkdir occurs on the load path.
async function directory(dir, create = false) {
  const root = path.parse(dir).root;
  let current = root;
  for (const part of dir.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let stat = await lstat(current);
    if (!stat && create) {
      try { await fs.mkdir(current, { mode: 0o700 }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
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

const sameFile = (left, right) => left && right && left.dev === right.dev && left.ino === right.ino;
const sameSnapshot = (left, right) => sameFile(left, right)
  && left.size === right.size && left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs;

async function readSnapshot(file, validate, empty) {
  if (!await directory(path.dirname(file))) return { value: empty(), revision: 'missing', bytes: null };
  const initial = await regularFile(file);
  if (!initial) return { value: empty(), revision: 'missing', bytes: null };
  if (initial.size > MAX_BYTES) throw tooLarge();
  // O_NOFOLLOW is available on POSIX. Windows additionally uses lstat plus
  // handle identity checks so existing reparse-point targets are not trusted.
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  let bytes;
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || !sameSnapshot(initial, opened)) throw conflict();
    // Bounded read, even if another writer grows the file after fstat.
    const buffer = Buffer.alloc(opened.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const read = await handle.read(buffer, length, buffer.length - length, length);
      if (!read.bytesRead) break;
      length += read.bytesRead;
    }
    if (length > MAX_BYTES) throw tooLarge();
    if (length !== opened.size || !sameSnapshot(opened, await handle.stat())) throw conflict();
    if (!await directory(path.dirname(file))) throw conflict();
    if (!sameSnapshot(opened, await regularFile(file))) throw conflict();
    bytes = buffer.subarray(0, length);
  } finally { await handle.close(); }
  let value;
  try {
    value = validate(JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)));
  } catch (cause) {
    throw Object.assign(failure('ERR_STORAGE_INVALID', '数据文件损坏或格式不正确，未覆盖原文件'), { cause });
  }
  return { value, revision: revisionOf(bytes), bytes };
}

async function writeTemp(target, bytes) {
  const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
  const handle = await fs.open(temp, 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    return temp;
  } catch (error) {
    await handle.close().catch(() => {});
    await fs.unlink(temp).catch(() => {});
    throw error;
  }
}

function createRuntime({ dataDir, workerFile = path.join(__dirname, 'devdesk', 'core-worker.cjs'), version = '0.1.1' } = {}) {
  if (typeof dataDir !== 'string' || !path.isAbsolute(dataDir)) throw new TypeError('dataDir must be an absolute host path');
  if (typeof workerFile !== 'string' || !path.isAbsolute(workerFile)) throw new TypeError('workerFile must be an absolute host path');
  if (typeof version !== 'string') throw new TypeError('version must be a string');
  // Never derive a storage path from a request, cwd, or the desktop app's data.
  const storageDir = path.join(path.resolve(dataDir), 'devdesk');
  const workers = new Set();
  const saves = new Set();
  let disposed = false;
  let disposing;
  const assertOpen = () => { if (disposed) throw disposedError(); };

  async function run(action, payload = {}, { signal } = {}) {
    assertOpen();
    if (typeof action !== 'string' || !actionSet.has(action)) throw failure('ERR_ACTION', '未知工具操作');
    if (!record(payload)) throw failure('ERR_INPUT', '工具参数必须是对象');
    if (signal !== undefined && !(signal instanceof AbortSignal)) throw new TypeError('signal must be an AbortSignal');
    const abortError = () => Object.assign(failure('ABORT_ERR', '计算已取消'), { name: 'AbortError' });
    if (signal?.aborted) throw abortError();
    if (workers.size >= 8) throw failure('ERR_WORKER_LIMIT', '最多同时运行 8 个计算任务');
    return new Promise((resolve, reject) => {
      let worker;
      try {
        worker = new Worker(workerFile, { workerData: { action, payload }, resourceLimits: { maxOldGenerationSizeMb: 512 } });
      } catch (error) { reject(error); return; }
      let timer;
      let abortSubscription;
      let completion;
      const job = {
        finish(error, result) {
          if (completion) return completion;
          clearTimeout(timer);
          abortSubscription?.[Symbol.dispose]();
          // Keep the slot reserved until termination finishes, including success.
          completion = (async () => {
            try { await worker.terminate(); }
            catch (cause) { error ||= cause; }
            finally {
              worker.removeAllListeners();
              workers.delete(job);
            }
            if (error) reject(error); else resolve(result);
          })();
          return completion;
        }
      };
      workers.add(job);
      worker.once('message', message => {
        if (!message || typeof message !== 'object') return job.finish(failure('ERR_WORKER_PROTOCOL', '计算线程返回无效数据'));
        if (Object.hasOwn(message, 'error')) return job.finish(failure('ERR_WORKER_ACTION', typeof message.error === 'string' ? message.error : '计算失败'));
        if (!Object.hasOwn(message, 'result')) return job.finish(failure('ERR_WORKER_PROTOCOL', '计算线程未返回结果'));
        return job.finish(null, message.result);
      });
      worker.once('messageerror', error => job.finish(error));
      worker.once('error', error => job.finish(error));
      worker.once('exit', code => job.finish(failure('ERR_WORKER_EXIT', `计算线程意外退出（${code}）`)));
      const timeout = action === 'regex' ? 2000 : 60000;
      timer = setTimeout(() => job.finish(Object.assign(failure('ERR_TIMEOUT', `计算超时（${timeout} ms）`), { name: 'TimeoutError' })), timeout);
      if (signal) abortSubscription = addAbortListener(signal, () => job.finish(abortError()));
    });
  }

  function store(name, validate, empty) {
    const file = path.join(storageDir, `${name}.json`);
    const backupDir = path.join(storageDir, 'backup');
    const backup = path.join(backupDir, `${name}.json`);
    const lock = path.join(storageDir, `.${name}.lock`);
    let loadedRevision;

    async function load() {
      assertOpen();
      try {
        const snapshot = await readSnapshot(file, validate, empty);
        assertOpen();
        loadedRevision = snapshot.revision;
        return { value: snapshot.value, revision: snapshot.revision };
      } catch (error) { loadedRevision = undefined; throw error; }
    }

    async function saveNow(input) {
      assertOpen();
      if (!record(input) || typeof input.expectedRevision !== 'string') throw failure('ERR_INPUT', '保存需要 value 和 expectedRevision');
      if (loadedRevision === undefined) throw failure('ERR_LOAD_REQUIRED', '请先成功加载数据再保存');
      const expectedRevision = input.expectedRevision;
      if (expectedRevision !== loadedRevision) throw conflict();
      const bytes = Buffer.from(JSON.stringify(validate(input.value)), 'utf8');
      if (bytes.length > MAX_BYTES) throw tooLarge();
      // First validate without creating anything, including on damaged files.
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
        try { lockHandle = await fs.open(lock, 'wx', 0o600); }
        catch (error) {
          if (error.code === 'EEXIST') throw failure('ERR_STORAGE_BUSY', '另一保存正在进行，请重新加载后重试');
          throw error;
        }
        // The exclusive lock serializes runtime instances/processes. It is not
        // automatically stolen: a stale lock must never permit a blind overwrite.
        const previous = await readSnapshot(file, validate, empty);
        if (previous.revision !== expectedRevision) throw conflict();
        assertOpen();
        if (previous.bytes !== null) {
          await directory(backupDir, true);
          await regularFile(backup);
          backupTemp = await writeTemp(backup, previous.bytes);
        }
        temp = await writeTemp(file, bytes);
        // Re-read immediately before replacement to catch external edits, damage,
        // deletion, and links introduced while preparing the temporary files.
        const current = await readSnapshot(file, validate, empty);
        if (current.revision !== expectedRevision) throw conflict();
        if (backupTemp) {
          await directory(backupDir);
          await regularFile(backup);
          assertOpen();
          await fs.rename(backupTemp, backup);
          backupTemp = undefined;
        }
        const finalSnapshot = await readSnapshot(file, validate, empty);
        if (finalSnapshot.revision !== expectedRevision) throw conflict();
        assertOpen();
        await fs.rename(temp, file);
        temp = undefined;
        loadedRevision = revisionOf(bytes);
        return { ok: true, revision: loadedRevision };
      } finally {
        if (temp) await fs.unlink(temp).catch(() => {});
        if (backupTemp) await fs.unlink(backupTemp).catch(() => {});
        if (lockHandle) {
          try { await lockHandle.close(); }
          finally { await fs.unlink(lock); }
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

  const notes = store('notes', validateNotes, () => ({ entries: {} }));
  const ideas = store('ideas', validateIdeas, emptyIdeas);
  function dispose() {
    if (!disposing) {
      disposed = true;
      disposing = Promise.allSettled([
        ...[...workers].map(job => job.finish(disposedError())),
        ...saves
      ]).then(() => undefined);
    }
    return disposing;
  }
  return Object.freeze({ version, run, loadNotes: notes.load, saveNotes: notes.save, loadIdeas: ideas.load, saveIdeas: ideas.save, dispose });
}

module.exports = { createRuntime, allowedActions };
