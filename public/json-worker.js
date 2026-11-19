/* Offline JSON engine. Only bounded summaries leave the worker unless explicitly requested. */
(() => {
  'use strict';
  const MAX_INPUT = 100 * 1024 * 1024;
  const EDIT_LIMIT = 2 * 1024 * 1024;
  const MAX_OUTPUT = 128 * 1024 * 1024;
  const PAGE_SIZE = 100;
  const MAX_DEPTH = 64;
  const MAX_EXPANDED = 256;
  const PREVIEW_LIMIT = 8192;

  function fail(message, code = 'JSON_ERROR') {
    return Object.assign(new Error(message), { code });
  }

  function byteLength(text, ceiling = Infinity) {
    let bytes = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c < 0x80) bytes++;
      else if (c < 0x800) bytes += 2;
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length &&
        text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff) {
        bytes += 4;
        i++;
      } else bytes += 3;
      if (bytes > ceiling) return bytes;
    }
    return bytes;
  }

  // Numeric values are never coerced to IEEE-754; their spelling is part of the data.
  class RawNumber {
    constructor(lexeme) { this.lexeme = lexeme; }
    toString() { return this.lexeme; }
  }

  const typeOf = value => value instanceof RawNumber ? 'number' :
    value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  const container = value => value !== null && typeof value === 'object' && !(value instanceof RawNumber);
  const clip = (text, size = 160) => text.length > size ? `${text.slice(0, size)}…` : text;
  const quote = (text, size = 160) => JSON.stringify(text.slice(0, size)) + (text.length > size ? '…' : '');

  function childCount(node) {
    if (!container(node.value)) return 0;
    if (Array.isArray(node.value)) return node.value.length;
    if (!node.keys) node.keys = Object.keys(node.value);
    return node.keys.length;
  }

  function childDescriptor(node, index) {
    const key = Array.isArray(node.value) ? String(index) : node.keys[index];
    return { value: node.value[key], key, index, parent: node, depth: node.depth + 1 };
  }

  // Iterative traversal retains one cursor per ancestor, never one cursor per sibling.
  function* walk(root) {
    const stack = [{ node: root, index: -1, count: 0 }];
    while (stack.length) {
      const frame = stack[stack.length - 1];
      if (frame.index === -1) {
        frame.index = 0;
        yield frame.node;
        frame.count = childCount(frame.node);
      }
      if (frame.index >= frame.count) stack.pop();
      else stack.push({ node: childDescriptor(frame.node, frame.index++), index: -1, count: 0 });
    }
  }

  function pointer(node, limit = Infinity) {
    const segments = [];
    for (let current = node; current.parent; current = current.parent) segments.push(current.key);
    let text = '';
    for (let i = segments.length - 1; i >= 0; i--) {
      const remaining = limit - text.length;
      if (remaining <= 0) return { text, truncated: true };
      const key = segments[i];
      const escaped = key.slice(0, remaining).replace(/~/g, '~0').replace(/\//g, '~1');
      const segment = `/${escaped}`;
      if (segment.length > remaining || key.length > remaining) {
        return { text: text + segment.slice(0, remaining), truncated: true };
      }
      text += segment;
    }
    return { text, truncated: false };
  }

  // Avoid JSON.stringify's recursion limit and bound pretty-print expansion.
  function serialize(value, { indent = 2, limit = MAX_OUTPUT, preview = false } = {}) {
    const unit = ' '.repeat(Math.max(0, Math.min(4, Number(indent) || 0)));
    const chunks = [];
    let buffer = '';
    let bytes = 0;
    let truncated = false;
    const stopped = {};
    const append = text => {
      const size = byteLength(text, limit - bytes);
      if (bytes + size > limit) {
        if (!preview) throw fail('输出超过 128 MiB 安全上限，请尝试压缩 JSON 或选择较小的子节点。', 'OUTPUT_LIMIT');
        let end = Math.min(text.length, limit - bytes);
        while (end && byteLength(text.slice(0, end)) > limit - bytes) end--;
        buffer += text.slice(0, end);
        truncated = true;
        throw stopped;
      }
      bytes += size;
      buffer += text;
      if (buffer.length >= 65536) {
        chunks.push(buffer);
        buffer = '';
      }
    };
    const newline = depth => {
      if (!unit) return;
      if (depth * unit.length + 1 > limit - bytes) {
        if (!preview) throw fail('缩进后的输出过大，请使用压缩模式。', 'OUTPUT_LIMIT');
        truncated = true;
        throw stopped;
      }
      append(`\n${unit.repeat(depth)}`);
    };
    const string = text => {
      if (preview && text.length > limit) {
        append(JSON.stringify(text.slice(0, limit)).slice(0, -1));
        truncated = true;
        throw stopped;
      }
      append(JSON.stringify(text));
    };
    const stack = [];
    const emit = (item, depth) => {
      if (!container(item)) {
        if (item instanceof RawNumber) append(item.lexeme);
        else if (typeof item === 'string') string(item);
        else append(JSON.stringify(item));
        return;
      }
      const array = Array.isArray(item);
      const keys = array ? null : Object.keys(item);
      const count = array ? item.length : keys.length;
      append(array ? '[' : '{');
      if (!count) append(array ? ']' : '}');
      else stack.push({ value: item, array, keys, count, index: 0, depth });
    };
    try {
      emit(value, 0);
      while (stack.length) {
        const frame = stack[stack.length - 1];
        if (frame.index === frame.count) {
          newline(frame.depth);
          append(frame.array ? ']' : '}');
          stack.pop();
          continue;
        }
        if (frame.index) append(',');
        newline(frame.depth + 1);
        const key = frame.array ? frame.index : frame.keys[frame.index];
        frame.index++;
        if (!frame.array) {
          string(key);
          append(unit ? ': ' : ':');
        }
        emit(frame.value[key], frame.depth + 1);
      }
    } catch (error) {
      if (error !== stopped) throw error;
    }
    chunks.push(buffer);
    return { text: chunks.join(''), bytes, truncated };
  }

  // Explicit container states avoid native reviver recursion limits. JSON.parse is
  // used only to decode already validated string tokens, never numeric values.
  function parseLossless(source) {
    let position = 0;
    const stack = [];
    const number = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
    const invalid = () => {
      throw new SyntaxError(`${position === source.length ? 'Unexpected end of JSON input' : 'Unexpected token'} at position ${position}`);
    };
    const whitespace = () => {
      while (source[position] === ' ' || source[position] === '\t' ||
        source[position] === '\r' || source[position] === '\n') position++;
    };
    const string = () => {
      const start = position++;
      let escaped = false;
      while (position < source.length) {
        const char = source[position];
        if (char === '"') {
          position++;
          return escaped ? JSON.parse(source.slice(start, position)) : source.slice(start + 1, position - 1);
        }
        if (source.charCodeAt(position) < 0x20) invalid();
        if (char === '\\') {
          escaped = true;
          position++;
          const escape = source[position];
          if (escape === 'u') {
            for (let i = 0; i < 4; i++) {
              position++;
              const hex = source[position];
              if (!(hex >= '0' && hex <= '9') && !(hex >= 'a' && hex <= 'f') &&
                !(hex >= 'A' && hex <= 'F')) invalid();
            }
          } else if (escape === undefined || !'"\\/bfnrt'.includes(escape)) invalid();
        }
        position++;
      }
      invalid();
    };
    const value = () => {
      const char = source[position];
      if (char === '"') return string();
      if (char === '[' || char === '{') {
        position++;
        const array = char === '[';
        const result = array ? [] : {};
        stack.push({ value: result, array, state: 'first', key: null });
        return result;
      }
      if (char === '-' || (char >= '0' && char <= '9')) {
        number.lastIndex = position;
        const match = number.exec(source);
        if (!match) invalid();
        position = number.lastIndex;
        return new RawNumber(match[0]);
      }
      for (const literal of ['true', 'false', 'null']) {
        if (source.startsWith(literal, position)) {
          position += literal.length;
          return literal === 'null' ? null : literal === 'true';
        }
      }
      invalid();
    };

    whitespace();
    const root = value();
    while (stack.length) {
      whitespace();
      const frame = stack[stack.length - 1];
      const char = source[position];
      const close = frame.array ? ']' : '}';
      if ((frame.state === 'first' || frame.state === 'comma') && char === close) {
        position++;
        stack.pop();
      } else if (frame.state === 'comma') {
        if (char !== ',') invalid();
        position++;
        frame.state = frame.array ? 'value' : 'key';
      } else if (!frame.array && (frame.state === 'first' || frame.state === 'key')) {
        if (char !== '"') invalid();
        frame.key = string();
        whitespace();
        if (source[position] !== ':') invalid();
        position++;
        frame.state = 'value';
      } else {
        frame.state = 'comma';
        const child = value();
        if (frame.array) frame.value.push(child);
        // Define own data properties, including __proto__, just like JSON.parse.
        else Object.defineProperty(frame.value, frame.key, {
          value: child, enumerable: true, configurable: true, writable: true,
        });
      }
    }
    whitespace();
    if (position !== source.length) invalid();
    return root;
  }

  function parseError(error, source, bom) {
    const native = String(error.message || error);
    let position;
    const match = native.match(/(?:at )?position\s+(\d+)/i);
    const coordinates = native.match(/line\s+(\d+)\s+column\s+(\d+)/i);
    if (match) position = Number(match[1]) + bom;
    else if (/unexpected end|end of JSON/i.test(native)) position = source.length;
    let line;
    let column;
    if (position !== undefined) {
      line = 1;
      column = 1;
      for (let i = 0; i < Math.min(position, source.length); i++) {
        if (source[i] === '\r') {
          line++;
          column = 1;
          if (source[i + 1] === '\n' && i + 1 < position) i++;
        } else if (source[i] === '\n') {
          line++;
          column = 1;
        } else column++;
      }
    } else if (coordinates) {
      line = Number(coordinates[1]);
      column = Number(coordinates[2]);
    }
    const location = line ? `第 ${line} 行，第 ${column} 列。` : '';
    return Object.assign(fail(`JSON 解析失败：${location}请检查双引号、逗号和括号。${clip(native, 220)}`, 'PARSE_ERROR'),
      { line, column, position });
  }

  class JsonEngine {
    constructor() {
      this.revision = 0;
      this.searchEpoch = 0;
      this.reset();
    }

    reset() {
      this.searchEpoch++;
      this.source = '';
      this.root = null;
      this.meta = null;
      this.nodes = new Map();
      this.expanded = new Map();
      this.searchNodes = new Set();
      this.selectedId = null;
      this.flat = null;
      this.nextId = 1;
    }

    register(node) {
      node.id = this.nextId++;
      this.nodes.set(node.id, node);
      return node;
    }

    node(id) {
      const node = this.nodes.get(Number(id));
      if (!node) throw fail('此节点已失效，请重新选择。', 'STALE_NODE');
      return node;
    }

    child(node, index) {
      childCount(node);
      if (!node.children) node.children = new Map();
      if (!node.children.has(index)) node.children.set(index, this.register(childDescriptor(node, index)));
      return node.children.get(index);
    }

    parse(text, revision) {
      this.reset();
      this.revision = revision;
      if (typeof text !== 'string') throw fail('请选择 JSON 文本文件。');
      if (text.length > MAX_INPUT || byteLength(text, MAX_INPUT) > MAX_INPUT) {
        throw fail('文件超过 100 MiB 上限，请拆分后再打开。', 'INPUT_LIMIT');
      }
      const bom = text.charCodeAt(0) === 0xfeff ? 1 : 0;
      let value;
      try { value = parseLossless(bom ? text.slice(1) : text); }
      catch (error) { throw parseError(error, text, bom); }
      this.source = text;
      this.root = this.register({ value, key: '', index: 0, parent: null, depth: 0 });
      const counts = { object: 0, array: 0, string: 0, number: 0, boolean: 0, null: 0 };
      let nodes = 0;
      let maxDepth = 0;
      for (const node of walk(this.root)) {
        counts[typeOf(node.value)]++;
        nodes++;
        maxDepth = Math.max(maxDepth, node.depth);
      }
      this.meta = { bytes: byteLength(text), type: typeOf(value), count: childCount(this.root),
        nodes, maxDepth, counts, pageSize: PAGE_SIZE, maxExpandDepth: MAX_DEPTH };
      if (this.meta.count) this.expanded.set(this.root.id, 0);
      return { meta: this.meta };
    }

    flatten() {
      if (this.flat) return this.flat;
      const rows = [];
      const stack = [{ kind: 'node', node: this.root }];
      while (stack.length) {
        const row = stack.pop();
        rows.push(row);
        if (row.kind !== 'node' || !this.expanded.has(row.node.id)) continue;
        const node = row.node;
        const count = childCount(node);
        const page = this.expanded.get(node.id);
        const start = page * PAGE_SIZE;
        const end = Math.min(start + PAGE_SIZE, count);
        if (count > PAGE_SIZE) stack.push({ kind: 'page', node, page, start, end, count });
        for (let i = end - 1; i >= start; i--) stack.push({ kind: 'node', node: this.child(node, i) });
      }
      this.flat = rows;
      return rows;
    }

    summary(node) {
      const type = typeOf(node.value);
      const count = childCount(node);
      let preview;
      if (type === 'object') preview = `{ ${count.toLocaleString('en-US')} 个属性 }`;
      else if (type === 'array') preview = `[ ${count.toLocaleString('en-US')} 项 ]`;
      else if (type === 'string') preview = quote(node.value);
      else preview = clip(String(node.value));
      return { id: node.id, type, count, depth: node.depth,
        label: node.parent ? (Array.isArray(node.parent.value) ? `[${node.index}]` : quote(node.key, 100)) : '$',
        preview, expanded: this.expanded.has(node.id), expandable: count > 0 && node.depth < MAX_DEPTH,
        depthLimited: count > 0 && node.depth >= MAX_DEPTH };
    }

    view(start = 0, count = 36) {
      const flat = this.flatten();
      count = Math.max(1, Math.min(120, Math.floor(Number(count) || 36)));
      start = Math.max(0, Math.min(Math.floor(Number(start) || 0), Math.max(0, flat.length - count)));
      return { start, total: flat.length, rows: flat.slice(start, start + count).map(row =>
        row.kind === 'node' ? { kind: 'node', ...this.summary(row.node) } :
          { kind: 'page', id: row.node.id, depth: row.node.depth + 1, page: row.page,
            start: row.start, end: row.end, count: row.count }) };
    }

    toggle(id) {
      const node = this.node(id);
      if (this.expanded.has(node.id)) {
        this.expanded.delete(node.id);
        // Release hidden expansions so the limit measures the currently expanded tree.
        for (const expandedId of this.expanded.keys()) {
          for (let parent = this.node(expandedId).parent; parent; parent = parent.parent) {
            if (parent.id === node.id) { this.expanded.delete(expandedId); break; }
          }
        }
      } else if (childCount(node)) {
        if (node.depth >= MAX_DEPTH) throw fail('树最多展开 64 层；仍可搜索、查看或复制更深的值。');
        if (this.expanded.size >= MAX_EXPANDED) throw fail('已展开 256 个节点，请先折叠部分节点。');
        this.expanded.set(node.id, 0);
      }
      this.flat = null;
      return {};
    }

    page(id, page) {
      const node = this.node(id);
      if (!this.expanded.has(node.id)) throw fail('请先展开此节点。');
      const last = Math.max(0, Math.ceil(childCount(node) / PAGE_SIZE) - 1);
      this.expanded.set(node.id, Math.max(0, Math.min(last, Math.floor(Number(page) || 0))));
      // Paging must not accumulate invisible expansions indefinitely.
      for (const expandedId of this.expanded.keys()) {
        if (expandedId === node.id) continue;
        for (let parent = this.node(expandedId).parent; parent; parent = parent.parent) {
          if (parent.id === node.id) { this.expanded.delete(expandedId); break; }
        }
      }
      this.flat = null;
      return {};
    }

    inspect(id) {
      const node = this.node(id);
      this.selectedId = node.id;
      const path = pointer(node, PREVIEW_LIMIT);
      const value = serialize(node.value, { limit: PREVIEW_LIMIT, preview: true });
      return { id: node.id, type: typeOf(node.value), count: childCount(node), depth: node.depth,
        pointer: path.text, pathTruncated: path.truncated, preview: value.text,
        truncated: value.truncated, stringLength: typeof node.value === 'string' ? node.value.length : null };
    }

    reveal(id) {
      const target = this.node(id);
      const chain = [];
      for (let node = target; node.parent; node = node.parent) chain.push(node);
      this.expanded.clear();
      let visible = this.root;
      for (let i = chain.length - 1; i >= 0 && visible.depth < MAX_DEPTH; i--) {
        this.expanded.set(visible.id, Math.floor(chain[i].index / PAGE_SIZE));
        visible = this.child(visible, chain[i].index);
      }
      this.flat = null;
      const index = this.flatten().findIndex(row => row.kind === 'node' && row.node.id === visible.id);
      const selection = this.inspect(target.depth > MAX_DEPTH ? target.id : visible.id);
      return { index: Math.max(0, index), limited: target.depth > MAX_DEPTH, selection };
    }

    async search(query, limit = 100) {
      const epoch = ++this.searchEpoch;
      const revision = this.revision;
      for (const id of this.searchNodes) {
        if (id !== this.selectedId) { this.nodes.delete(id); this.searchNodes.delete(id); }
      }
      query = String(query || '').trim().toLowerCase();
      if (query.length > 1024) throw fail('搜索词请控制在 1024 个字符以内。');
      limit = Math.max(1, Math.min(100, Math.floor(Number(limit) || 100)));
      if (!query) return { results: [], hasMore: false, scanned: 0 };
      const matches = [];
      let scanned = 0;
      let hasMore = false;
      let sliceStart = Date.now();
      for (const node of walk(this.root)) {
        scanned++;
        const keyMatch = node.parent && node.key.toLowerCase().includes(query);
        const valueMatch = !container(node.value) && String(node.value).toLowerCase().includes(query);
        if (keyMatch || valueMatch) {
          if (matches.length === limit) { hasMore = true; break; }
          matches.push(node);
        }
        if (scanned % 256 === 0 && Date.now() - sliceStart >= 8) {
          await new Promise(resolve => setTimeout(resolve, 0));
          if (epoch !== this.searchEpoch || revision !== this.revision) throw fail('搜索已取消。', 'CANCELED');
          sliceStart = Date.now();
        }
      }
      if (epoch !== this.searchEpoch || revision !== this.revision) throw fail('搜索已取消。', 'CANCELED');
      const results = matches.map(match => {
        const node = match.id ? match : this.register(match);
        if (node !== this.root) this.searchNodes.add(node.id);
        const path = pointer(node, 240);
        const summary = this.summary(node);
        return { id: node.id, type: summary.type, label: summary.label, preview: summary.preview,
          pointer: path.text, pathTruncated: path.truncated };
      });
      return { results, hasMore, scanned };
    }

    async handle(message) {
      const { type, revision } = message;
      if (type === 'parse' || type === 'invalidate') {
        if (!Number.isSafeInteger(revision) || revision < this.revision) throw fail('操作已过期。', 'CANCELED');
        if (type === 'parse') return this.parse(message.text, revision);
        this.reset();
        this.revision = revision;
        return {};
      }
      if (revision !== this.revision || !this.root) throw fail('请先解析最新的 JSON。', 'CANCELED');
      switch (type) {
        case 'view': return this.view(message.start, message.count);
        case 'toggle': return this.toggle(message.nodeId);
        case 'page': return this.page(message.nodeId, message.page);
        case 'collapse': this.expanded.clear(); this.flat = null; return {};
        case 'inspect': return this.inspect(message.nodeId);
        case 'reveal': return this.reveal(message.nodeId);
        case 'search': return this.search(message.query, message.limit);
        case 'cancelSearch': this.searchEpoch++; return {};
        case 'format': {
          const output = serialize(this.root.value, { indent: message.indent });
          this.source = output.text;
          this.meta = { ...this.meta, bytes: output.bytes };
          return { meta: this.meta, large: output.bytes > EDIT_LIMIT,
            text: output.bytes <= EDIT_LIMIT ? output.text : null };
        }
        case 'output': {
          if (message.target === 'path') return { text: pointer(this.node(message.nodeId)).text };
          if (message.target === 'raw') {
            const value = this.node(message.nodeId).value;
            if (typeof value !== 'string') throw fail('只有字符串可以复制原始文本。');
            return { text: value };
          }
          const value = message.target === 'value' ? this.node(message.nodeId).value : this.root.value;
          return serialize(value, { indent: message.indent });
        }
        default: throw fail('无法识别 JSON 工作线程操作。');
      }
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { JsonEngine, byteLength, serialize, MAX_INPUT, EDIT_LIMIT, MAX_DEPTH, PAGE_SIZE };
  }
  if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    const engine = new JsonEngine();
    self.onmessage = async ({ data }) => {
      try {
        const result = await engine.handle(data);
        self.postMessage({ id: data.id, revision: data.revision, ok: true, result });
      } catch (error) {
        self.postMessage({ id: data.id, revision: data.revision, ok: false,
          error: { message: error.message || 'JSON 处理失败，请重新打开文件。', code: error.code || 'JSON_ERROR',
            line: error.line, column: error.column, position: error.position } });
      }
    };
  }
})();
