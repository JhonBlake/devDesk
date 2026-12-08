var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};

// node_modules/yaml/dist/nodes/identity.js
var require_identity = __commonJS({
  "node_modules/yaml/dist/nodes/identity.js"(exports2) {
    "use strict";
    var ALIAS = Symbol.for("yaml.alias");
    var DOC = Symbol.for("yaml.document");
    var MAP = Symbol.for("yaml.map");
    var PAIR = Symbol.for("yaml.pair");
    var SCALAR = Symbol.for("yaml.scalar");
    var SEQ = Symbol.for("yaml.seq");
    var NODE_TYPE = Symbol.for("yaml.node.type");
    var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
    var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
    var isMap = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
    var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
    var isScalar = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
    var isSeq = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
    function isCollection(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case MAP:
          case SEQ:
            return true;
        }
      return false;
    }
    function isNode(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case ALIAS:
          case MAP:
          case SCALAR:
          case SEQ:
            return true;
        }
      return false;
    }
    var hasAnchor = (node) => (isScalar(node) || isCollection(node)) && !!node.anchor;
    exports2.ALIAS = ALIAS;
    exports2.DOC = DOC;
    exports2.MAP = MAP;
    exports2.NODE_TYPE = NODE_TYPE;
    exports2.PAIR = PAIR;
    exports2.SCALAR = SCALAR;
    exports2.SEQ = SEQ;
    exports2.hasAnchor = hasAnchor;
    exports2.isAlias = isAlias;
    exports2.isCollection = isCollection;
    exports2.isDocument = isDocument;
    exports2.isMap = isMap;
    exports2.isNode = isNode;
    exports2.isPair = isPair;
    exports2.isScalar = isScalar;
    exports2.isSeq = isSeq;
  }
});

// node_modules/yaml/dist/visit.js
var require_visit = __commonJS({
  "node_modules/yaml/dist/visit.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var BREAK = Symbol("break visit");
    var SKIP = Symbol("skip children");
    var REMOVE = Symbol("remove node");
    function visit(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        visit_(null, node, visitor_, Object.freeze([]));
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    function visit_(key, node, visitor, path) {
      const ctrl = callVisitor(key, node, visitor, path);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path, ctrl);
        return visit_(key, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path = Object.freeze(path.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = visit_(i, node.items[i], visitor, path);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path = Object.freeze(path.concat(node));
          const ck = visit_("key", node.key, visitor, path);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    async function visitAsync(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        await visitAsync_(null, node, visitor_, Object.freeze([]));
    }
    visitAsync.BREAK = BREAK;
    visitAsync.SKIP = SKIP;
    visitAsync.REMOVE = REMOVE;
    async function visitAsync_(key, node, visitor, path) {
      const ctrl = await callVisitor(key, node, visitor, path);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path, ctrl);
        return visitAsync_(key, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path = Object.freeze(path.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = await visitAsync_(i, node.items[i], visitor, path);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path = Object.freeze(path.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    function initVisitor(visitor) {
      if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
        return Object.assign({
          Alias: visitor.Node,
          Map: visitor.Node,
          Scalar: visitor.Node,
          Seq: visitor.Node
        }, visitor.Value && {
          Map: visitor.Value,
          Scalar: visitor.Value,
          Seq: visitor.Value
        }, visitor.Collection && {
          Map: visitor.Collection,
          Seq: visitor.Collection
        }, visitor);
      }
      return visitor;
    }
    function callVisitor(key, node, visitor, path) {
      if (typeof visitor === "function")
        return visitor(key, node, path);
      if (identity.isMap(node))
        return visitor.Map?.(key, node, path);
      if (identity.isSeq(node))
        return visitor.Seq?.(key, node, path);
      if (identity.isPair(node))
        return visitor.Pair?.(key, node, path);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key, node, path);
      if (identity.isAlias(node))
        return visitor.Alias?.(key, node, path);
      return void 0;
    }
    function replaceNode(key, path, node) {
      const parent = path[path.length - 1];
      if (identity.isCollection(parent)) {
        parent.items[key] = node;
      } else if (identity.isPair(parent)) {
        if (key === "key")
          parent.key = node;
        else
          parent.value = node;
      } else if (identity.isDocument(parent)) {
        parent.contents = node;
      } else {
        const pt = identity.isAlias(parent) ? "alias" : "scalar";
        throw new Error(`Cannot replace node with ${pt} parent`);
      }
    }
    exports2.visit = visit;
    exports2.visitAsync = visitAsync;
  }
});

// node_modules/yaml/dist/doc/directives.js
var require_directives = __commonJS({
  "node_modules/yaml/dist/doc/directives.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    var escapeChars = {
      "!": "%21",
      ",": "%2C",
      "[": "%5B",
      "]": "%5D",
      "{": "%7B",
      "}": "%7D"
    };
    var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
    var Directives = class _Directives {
      constructor(yaml, tags) {
        this.docStart = null;
        this.docEnd = false;
        this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
        this.tags = Object.assign({}, _Directives.defaultTags, tags);
      }
      clone() {
        const copy = new _Directives(this.yaml, this.tags);
        copy.docStart = this.docStart;
        return copy;
      }
      /**
       * During parsing, get a Directives instance for the current document and
       * update the stream state according to the current version's spec.
       */
      atDocument() {
        const res = new _Directives(this.yaml, this.tags);
        switch (this.yaml.version) {
          case "1.1":
            this.atNextDocument = true;
            break;
          case "1.2":
            this.atNextDocument = false;
            this.yaml = {
              explicit: _Directives.defaultYaml.explicit,
              version: "1.2"
            };
            this.tags = Object.assign({}, _Directives.defaultTags);
            break;
        }
        return res;
      }
      /**
       * @param onError - May be called even if the action was successful
       * @returns `true` on success
       */
      add(line, onError) {
        if (this.atNextDocument) {
          this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
          this.tags = Object.assign({}, _Directives.defaultTags);
          this.atNextDocument = false;
        }
        const parts = line.trim().split(/[ \t]+/);
        const name = parts.shift();
        switch (name) {
          case "%TAG": {
            if (parts.length !== 2) {
              onError(0, "%TAG directive should contain exactly two parts");
              if (parts.length < 2)
                return false;
            }
            const [handle, prefix] = parts;
            this.tags[handle] = prefix;
            return true;
          }
          case "%YAML": {
            this.yaml.explicit = true;
            if (parts.length !== 1) {
              onError(0, "%YAML directive should contain exactly one part");
              return false;
            }
            const [version] = parts;
            if (version === "1.1" || version === "1.2") {
              this.yaml.version = version;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version);
              onError(6, `Unsupported YAML version ${version}`, isValid);
              return false;
            }
          }
          default:
            onError(0, `Unknown directive ${name}`, true);
            return false;
        }
      }
      /**
       * Resolves a tag, matching handles to those defined in %TAG directives.
       *
       * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
       *   `'!local'` tag, or `null` if unresolvable.
       */
      tagName(source, onError) {
        if (source === "!")
          return "!";
        if (source[0] !== "!") {
          onError(`Not a valid tag: ${source}`);
          return null;
        }
        if (source[1] === "<") {
          const verbatim = source.slice(2, -1);
          if (verbatim === "!" || verbatim === "!!") {
            onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
            return null;
          }
          if (source[source.length - 1] !== ">")
            onError("Verbatim tags must end with a >");
          return verbatim;
        }
        const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
        if (!suffix)
          onError(`The ${source} tag has no suffix`);
        const prefix = this.tags[handle];
        if (prefix) {
          try {
            return prefix + decodeURIComponent(suffix);
          } catch (error) {
            onError(String(error));
            return null;
          }
        }
        if (handle === "!")
          return source;
        onError(`Could not resolve tag: ${source}`);
        return null;
      }
      /**
       * Given a fully resolved tag, returns its printable string form,
       * taking into account current tag prefixes and defaults.
       */
      tagString(tag) {
        for (const [handle, prefix] of Object.entries(this.tags)) {
          if (tag.startsWith(prefix))
            return handle + escapeTagName(tag.substring(prefix.length));
        }
        return tag[0] === "!" ? tag : `!<${tag}>`;
      }
      toString(doc) {
        const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
        const tagEntries = Object.entries(this.tags);
        let tagNames;
        if (doc && tagEntries.length > 0 && identity.isNode(doc.contents)) {
          const tags = {};
          visit.visit(doc.contents, (_key, node) => {
            if (identity.isNode(node) && node.tag)
              tags[node.tag] = true;
          });
          tagNames = Object.keys(tags);
        } else
          tagNames = [];
        for (const [handle, prefix] of tagEntries) {
          if (handle === "!!" && prefix === "tag:yaml.org,2002:")
            continue;
          if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
            lines.push(`%TAG ${handle} ${prefix}`);
        }
        return lines.join("\n");
      }
    };
    Directives.defaultYaml = { explicit: false, version: "1.2" };
    Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
    exports2.Directives = Directives;
  }
});

// node_modules/yaml/dist/doc/anchors.js
var require_anchors = __commonJS({
  "node_modules/yaml/dist/doc/anchors.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    function anchorIsValid(anchor) {
      if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
        const sa = JSON.stringify(anchor);
        const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
        throw new Error(msg);
      }
      return true;
    }
    function anchorNames(root) {
      const anchors = /* @__PURE__ */ new Set();
      visit.visit(root, {
        Value(_key, node) {
          if (node.anchor)
            anchors.add(node.anchor);
        }
      });
      return anchors;
    }
    function findNewAnchor(prefix, exclude) {
      for (let i = 1; true; ++i) {
        const name = `${prefix}${i}`;
        if (!exclude.has(name))
          return name;
      }
    }
    function createNodeAnchors(doc, prefix) {
      const aliasObjects = [];
      const sourceObjects = /* @__PURE__ */ new Map();
      let prevAnchors = null;
      return {
        onAnchor: (source) => {
          aliasObjects.push(source);
          prevAnchors ?? (prevAnchors = anchorNames(doc));
          const anchor = findNewAnchor(prefix, prevAnchors);
          prevAnchors.add(anchor);
          return anchor;
        },
        /**
         * With circular references, the source node is only resolved after all
         * of its child nodes are. This is why anchors are set only after all of
         * the nodes have been created.
         */
        setAnchors: () => {
          for (const source of aliasObjects) {
            const ref = sourceObjects.get(source);
            if (typeof ref === "object" && ref.anchor && (identity.isScalar(ref.node) || identity.isCollection(ref.node))) {
              ref.node.anchor = ref.anchor;
            } else {
              const error = new Error("Failed to resolve repeated object (this should not happen)");
              error.source = source;
              throw error;
            }
          }
        },
        sourceObjects
      };
    }
    exports2.anchorIsValid = anchorIsValid;
    exports2.anchorNames = anchorNames;
    exports2.createNodeAnchors = createNodeAnchors;
    exports2.findNewAnchor = findNewAnchor;
  }
});

// node_modules/yaml/dist/doc/applyReviver.js
var require_applyReviver = __commonJS({
  "node_modules/yaml/dist/doc/applyReviver.js"(exports2) {
    "use strict";
    function applyReviver(reviver, obj, key, val) {
      if (val && typeof val === "object") {
        if (Array.isArray(val)) {
          for (let i = 0, len = val.length; i < len; ++i) {
            const v0 = val[i];
            const v1 = applyReviver(reviver, val, String(i), v0);
            if (v1 === void 0)
              delete val[i];
            else if (v1 !== v0)
              val[i] = v1;
          }
        } else if (val instanceof Map) {
          for (const k of Array.from(val.keys())) {
            const v0 = val.get(k);
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              val.delete(k);
            else if (v1 !== v0)
              val.set(k, v1);
          }
        } else if (val instanceof Set) {
          for (const v0 of Array.from(val)) {
            const v1 = applyReviver(reviver, val, v0, v0);
            if (v1 === void 0)
              val.delete(v0);
            else if (v1 !== v0) {
              val.delete(v0);
              val.add(v1);
            }
          }
        } else {
          for (const [k, v0] of Object.entries(val)) {
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              delete val[k];
            else if (v1 !== v0)
              val[k] = v1;
          }
        }
      }
      return reviver.call(obj, key, val);
    }
    exports2.applyReviver = applyReviver;
  }
});

// node_modules/yaml/dist/nodes/toJS.js
var require_toJS = __commonJS({
  "node_modules/yaml/dist/nodes/toJS.js"(exports2) {
    "use strict";
    var identity = require_identity();
    function toJS(value, arg, ctx) {
      if (Array.isArray(value))
        return value.map((v, i) => toJS(v, String(i), ctx));
      if (value && typeof value.toJSON === "function") {
        if (!ctx || !identity.hasAnchor(value))
          return value.toJSON(arg, ctx);
        const data = { aliasCount: 0, count: 1, res: void 0 };
        ctx.anchors.set(value, data);
        ctx.onCreate = (res2) => {
          data.res = res2;
          delete ctx.onCreate;
        };
        const res = value.toJSON(arg, ctx);
        if (ctx.onCreate)
          ctx.onCreate(res);
        return res;
      }
      if (typeof value === "bigint" && !ctx?.keep)
        return Number(value);
      return value;
    }
    exports2.toJS = toJS;
  }
});

// node_modules/yaml/dist/nodes/Node.js
var require_Node = __commonJS({
  "node_modules/yaml/dist/nodes/Node.js"(exports2) {
    "use strict";
    var applyReviver = require_applyReviver();
    var identity = require_identity();
    var toJS = require_toJS();
    var NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: type });
      }
      /** Create a copy of this node.  */
      clone() {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** A plain JavaScript representation of this node. */
      toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        if (!identity.isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
    exports2.NodeBase = NodeBase;
  }
});

// node_modules/yaml/dist/nodes/Alias.js
var require_Alias = __commonJS({
  "node_modules/yaml/dist/nodes/Alias.js"(exports2) {
    "use strict";
    var anchors = require_anchors();
    var visit = require_visit();
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var Alias = class extends Node.NodeBase {
      constructor(source) {
        super(identity.ALIAS);
        this.source = source;
        Object.defineProperty(this, "tag", {
          set() {
            throw new Error("Alias nodes cannot have tags");
          }
        });
      }
      /**
       * Resolve the value of this alias within `doc`, finding the last
       * instance of the `source` anchor before this node.
       */
      resolve(doc, ctx) {
        if (ctx?.maxAliasCount === 0)
          throw new ReferenceError("Alias resolution is disabled");
        let nodes;
        if (ctx?.aliasResolveCache) {
          nodes = ctx.aliasResolveCache;
        } else {
          nodes = [];
          visit.visit(doc, {
            Node: (_key, node) => {
              if (identity.isAlias(node) || identity.hasAnchor(node))
                nodes.push(node);
            }
          });
          if (ctx)
            ctx.aliasResolveCache = nodes;
        }
        let found = void 0;
        for (const node of nodes) {
          if (node === this)
            break;
          if (node.anchor === this.source)
            found = node;
        }
        if (found && ctx) {
          const { anchors: anchors2, doc: doc2, maxAliasCount } = ctx;
          let data = anchors2.get(found);
          if (!data) {
            toJS.toJS(found, null, ctx);
            data = anchors2.get(found);
          }
          if (data?.res === void 0) {
            const msg = "This should not happen: Alias anchor was not resolved?";
            throw new ReferenceError(msg);
          }
          if (maxAliasCount >= 0) {
            data.count += 1;
            if (data.aliasCount === 0)
              data.aliasCount = getAliasCount(doc2, found, anchors2);
            if (data.count * data.aliasCount > maxAliasCount) {
              const msg = "Excessive alias count indicates a resource exhaustion attack";
              throw new ReferenceError(msg);
            }
          }
        }
        return found;
      }
      toJSON(_arg, ctx) {
        if (!ctx)
          return { source: this.source };
        const source = this.resolve(ctx.doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        return ctx.anchors.get(source).res;
      }
      toString(ctx, _onComment, _onChompKeep) {
        const src = `*${this.source}`;
        if (ctx) {
          anchors.anchorIsValid(this.source);
          if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
            const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
            throw new Error(msg);
          }
          if (ctx.implicitKey)
            return `${src} `;
        }
        return src;
      }
    };
    function getAliasCount(doc, node, anchors2) {
      if (identity.isAlias(node)) {
        const source = node.resolve(doc);
        const anchor = anchors2 && source && anchors2.get(source);
        return anchor ? anchor.count * anchor.aliasCount : 0;
      } else if (identity.isCollection(node)) {
        let count = 0;
        for (const item of node.items) {
          const c = getAliasCount(doc, item, anchors2);
          if (c > count)
            count = c;
        }
        return count;
      } else if (identity.isPair(node)) {
        const kc = getAliasCount(doc, node.key, anchors2);
        const vc = getAliasCount(doc, node.value, anchors2);
        return Math.max(kc, vc);
      }
      return 1;
    }
    exports2.Alias = Alias;
  }
});

// node_modules/yaml/dist/nodes/Scalar.js
var require_Scalar = __commonJS({
  "node_modules/yaml/dist/nodes/Scalar.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    var Scalar = class extends Node.NodeBase {
      constructor(value) {
        super(identity.SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS.toJS(this.value, arg, ctx);
      }
      toString() {
        return String(this.value);
      }
    };
    Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
    Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
    Scalar.PLAIN = "PLAIN";
    Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
    Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
    exports2.Scalar = Scalar;
    exports2.isScalarValue = isScalarValue;
  }
});

// node_modules/yaml/dist/doc/createNode.js
var require_createNode = __commonJS({
  "node_modules/yaml/dist/doc/createNode.js"(exports2) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var defaultTagPrefix = "tag:yaml.org,2002:";
    function findTagObject(value, tagName, tags) {
      if (tagName) {
        const match = tags.filter((t) => t.tag === tagName);
        const tagObj = match.find((t) => !t.format) ?? match[0];
        if (!tagObj)
          throw new Error(`Tag ${tagName} not found`);
        return tagObj;
      }
      return tags.find((t) => t.identify?.(value) && !t.format);
    }
    function createNode(value, tagName, ctx) {
      if (identity.isDocument(value))
        value = value.contents;
      if (identity.isNode(value))
        return value;
      if (identity.isPair(value)) {
        const map = ctx.schema[identity.MAP].createNode?.(ctx.schema, null, ctx);
        map.items.push(value);
        return map;
      }
      if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
        value = value.valueOf();
      }
      const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
      let ref = void 0;
      if (aliasDuplicateObjects && value && typeof value === "object") {
        ref = sourceObjects.get(value);
        if (ref) {
          ref.anchor ?? (ref.anchor = onAnchor(value));
          return new Alias.Alias(ref.anchor);
        } else {
          ref = { anchor: null, node: null };
          sourceObjects.set(value, ref);
        }
      }
      if (tagName?.startsWith("!!"))
        tagName = defaultTagPrefix + tagName.slice(2);
      let tagObj = findTagObject(value, tagName, schema.tags);
      if (!tagObj) {
        if (value && typeof value.toJSON === "function") {
          value = value.toJSON();
        }
        if (!value || typeof value !== "object") {
          const node2 = new Scalar.Scalar(value);
          if (ref)
            ref.node = node2;
          return node2;
        }
        tagObj = value instanceof Map ? schema[identity.MAP] : Symbol.iterator in Object(value) ? schema[identity.SEQ] : schema[identity.MAP];
      }
      if (onTagObj) {
        onTagObj(tagObj);
        delete ctx.onTagObj;
      }
      const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar.Scalar(value);
      if (tagName)
        node.tag = tagName;
      else if (!tagObj.default)
        node.tag = tagObj.tag;
      if (ref)
        ref.node = node;
      return node;
    }
    exports2.createNode = createNode;
  }
});

// node_modules/yaml/dist/nodes/Collection.js
var require_Collection = __commonJS({
  "node_modules/yaml/dist/nodes/Collection.js"(exports2) {
    "use strict";
    var createNode = require_createNode();
    var identity = require_identity();
    var Node = require_Node();
    function collectionFromPath(schema, path, value) {
      let v = value;
      for (let i = path.length - 1; i >= 0; --i) {
        const k = path[i];
        if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
          const a = [];
          a[k] = v;
          v = a;
        } else {
          v = /* @__PURE__ */ new Map([[k, v]]);
        }
      }
      return createNode.createNode(v, void 0, {
        aliasDuplicateObjects: false,
        keepUndefined: false,
        onAnchor: () => {
          throw new Error("This should not happen, please report a bug.");
        },
        schema,
        sourceObjects: /* @__PURE__ */ new Map()
      });
    }
    var isEmptyPath = (path) => path == null || typeof path === "object" && !!path[Symbol.iterator]().next().done;
    var Collection = class extends Node.NodeBase {
      constructor(type, schema) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }
      /**
       * Create a copy of this collection.
       *
       * @param schema - If defined, overwrites the original's schema
       */
      clone(schema) {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema)
          copy.schema = schema;
        copy.items = copy.items.map((it) => identity.isNode(it) || identity.isPair(it) ? it.clone(schema) : it);
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /**
       * Adds a value to the collection. For `!!map` and `!!omap` the value must
       * be a Pair instance or a `{ key, value }` object, which may not have a key
       * that already exists in the map.
       */
      addIn(path, value) {
        if (isEmptyPath(path))
          this.add(value);
        else {
          const [key, ...rest] = path;
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.addIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
      /**
       * Removes a value from the collection.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        const [key, ...rest] = path;
        if (rest.length === 0)
          return this.delete(key);
        const node = this.get(key, true);
        if (identity.isCollection(node))
          return node.deleteIn(rest);
        else
          throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        const [key, ...rest] = path;
        const node = this.get(key, true);
        if (rest.length === 0)
          return !keepScalar && identity.isScalar(node) ? node.value : node;
        else
          return identity.isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!identity.isPair(node))
            return false;
          const n = node.value;
          return n == null || allowScalar && identity.isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
        });
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       */
      hasIn(path) {
        const [key, ...rest] = path;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return identity.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        const [key, ...rest] = path;
        if (rest.length === 0) {
          this.set(key, value);
        } else {
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
    };
    exports2.Collection = Collection;
    exports2.collectionFromPath = collectionFromPath;
    exports2.isEmptyPath = isEmptyPath;
  }
});

// node_modules/yaml/dist/stringify/stringifyComment.js
var require_stringifyComment = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyComment.js"(exports2) {
    "use strict";
    var stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;
    exports2.indentComment = indentComment;
    exports2.lineComment = lineComment;
    exports2.stringifyComment = stringifyComment;
  }
});

// node_modules/yaml/dist/stringify/foldFlowLines.js
var require_foldFlowLines = __commonJS({
  "node_modules/yaml/dist/stringify/foldFlowLines.js"(exports2) {
    "use strict";
    var FOLD_FLOW = "flow";
    var FOLD_BLOCK = "block";
    var FOLD_QUOTED = "quoted";
    function foldFlowLines(text, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
      if (!lineWidth || lineWidth < 0)
        return text;
      if (lineWidth < minContentWidth)
        minContentWidth = 0;
      const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
      if (text.length <= endStep)
        return text;
      const folds = [];
      const escapedFolds = {};
      let end = lineWidth - indent.length;
      if (typeof indentAtStart === "number") {
        if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
          folds.push(0);
        else
          end = lineWidth - indentAtStart;
      }
      let split = void 0;
      let prev = void 0;
      let overflow = false;
      let i = -1;
      let escStart = -1;
      let escEnd = -1;
      if (mode === FOLD_BLOCK) {
        i = consumeMoreIndentedLines(text, i, indent.length);
        if (i !== -1)
          end = i + endStep;
      }
      for (let ch; ch = text[i += 1]; ) {
        if (mode === FOLD_QUOTED && ch === "\\") {
          escStart = i;
          switch (text[i + 1]) {
            case "x":
              i += 3;
              break;
            case "u":
              i += 5;
              break;
            case "U":
              i += 9;
              break;
            default:
              i += 1;
          }
          escEnd = i;
        }
        if (ch === "\n") {
          if (mode === FOLD_BLOCK)
            i = consumeMoreIndentedLines(text, i, indent.length);
          end = i + indent.length + endStep;
          split = void 0;
        } else {
          if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
            const next = text[i + 1];
            if (next && next !== " " && next !== "\n" && next !== "	")
              split = i;
          }
          if (i >= end) {
            if (split) {
              folds.push(split);
              end = split + endStep;
              split = void 0;
            } else if (mode === FOLD_QUOTED) {
              while (prev === " " || prev === "	") {
                prev = ch;
                ch = text[i += 1];
                overflow = true;
              }
              const j = i > escEnd + 1 ? i - 2 : escStart - 1;
              if (escapedFolds[j])
                return text;
              folds.push(j);
              escapedFolds[j] = true;
              end = j + endStep;
              split = void 0;
            } else {
              overflow = true;
            }
          }
        }
        prev = ch;
      }
      if (overflow && onOverflow)
        onOverflow();
      if (folds.length === 0)
        return text;
      if (onFold)
        onFold();
      let res = text.slice(0, folds[0]);
      for (let i2 = 0; i2 < folds.length; ++i2) {
        const fold = folds[i2];
        const end2 = folds[i2 + 1] || text.length;
        if (fold === 0)
          res = `
${indent}${text.slice(0, end2)}`;
        else {
          if (mode === FOLD_QUOTED && escapedFolds[fold])
            res += `${text[fold]}\\`;
          res += `
${indent}${text.slice(fold + 1, end2)}`;
        }
      }
      return res;
    }
    function consumeMoreIndentedLines(text, i, indent) {
      let end = i;
      let start = i + 1;
      let ch = text[start];
      while (ch === " " || ch === "	") {
        if (i < start + indent) {
          ch = text[++i];
        } else {
          do {
            ch = text[++i];
          } while (ch && ch !== "\n");
          end = i;
          start = i + 1;
          ch = text[start];
        }
      }
      return end;
    }
    exports2.FOLD_BLOCK = FOLD_BLOCK;
    exports2.FOLD_FLOW = FOLD_FLOW;
    exports2.FOLD_QUOTED = FOLD_QUOTED;
    exports2.foldFlowLines = foldFlowLines;
  }
});

// node_modules/yaml/dist/stringify/stringifyString.js
var require_stringifyString = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyString.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var foldFlowLines = require_foldFlowLines();
    var getFoldOptions = (ctx, isBlock) => ({
      indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
      lineWidth: ctx.options.lineWidth,
      minContentWidth: ctx.options.minContentWidth
    });
    var containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
    function lineLengthOverLimit(str, lineWidth, indentLength) {
      if (!lineWidth || lineWidth < 0)
        return false;
      const limit = lineWidth - indentLength;
      const strLen = str.length;
      if (strLen <= limit)
        return false;
      for (let i = 0, start = 0; i < strLen; ++i) {
        if (str[i] === "\n") {
          if (i - start > limit)
            return true;
          start = i + 1;
          if (strLen - start <= limit)
            return false;
        }
      }
      return true;
    }
    function doubleQuotedString(value, ctx) {
      const json = JSON.stringify(value);
      if (ctx.options.doubleQuotedAsJSON)
        return json;
      const { implicitKey } = ctx;
      const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      let str = "";
      let start = 0;
      for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
        if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
          str += json.slice(start, i) + "\\ ";
          i += 1;
          start = i;
          ch = "\\";
        }
        if (ch === "\\")
          switch (json[i + 1]) {
            case "u":
              {
                str += json.slice(start, i);
                const code = json.substr(i + 2, 4);
                switch (code) {
                  case "0000":
                    str += "\\0";
                    break;
                  case "0007":
                    str += "\\a";
                    break;
                  case "000b":
                    str += "\\v";
                    break;
                  case "001b":
                    str += "\\e";
                    break;
                  case "0085":
                    str += "\\N";
                    break;
                  case "00a0":
                    str += "\\_";
                    break;
                  case "2028":
                    str += "\\L";
                    break;
                  case "2029":
                    str += "\\P";
                    break;
                  default:
                    if (code.substr(0, 2) === "00")
                      str += "\\x" + code.substr(2);
                    else
                      str += json.substr(i, 6);
                }
                i += 5;
                start = i + 1;
              }
              break;
            case "n":
              if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
                i += 1;
              } else {
                str += json.slice(start, i) + "\n\n";
                while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
                  str += "\n";
                  i += 2;
                }
                str += indent;
                if (json[i + 2] === " ")
                  str += "\\";
                i += 1;
                start = i + 1;
              }
              break;
            default:
              i += 1;
          }
      }
      str = start ? str + json.slice(start) : json;
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
    }
    function singleQuotedString(value, ctx) {
      if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
        return doubleQuotedString(value, ctx);
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
      return ctx.implicitKey ? res : foldFlowLines.foldFlowLines(res, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function quotedString(value, ctx) {
      const { singleQuote } = ctx.options;
      let qs;
      if (singleQuote === false)
        qs = doubleQuotedString;
      else {
        const hasDouble = value.includes('"');
        const hasSingle = value.includes("'");
        if (hasDouble && !hasSingle)
          qs = singleQuotedString;
        else if (hasSingle && !hasDouble)
          qs = doubleQuotedString;
        else
          qs = singleQuote ? singleQuotedString : doubleQuotedString;
      }
      return qs(value, ctx);
    }
    var blockEndNewlines;
    try {
      blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
    } catch {
      blockEndNewlines = /\n+(?!\n|$)/g;
    }
    function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
      const { blockQuote, commentString, lineWidth } = ctx.options;
      if (!blockQuote || /\n[\t ]+$/.test(value)) {
        return quotedString(value, ctx);
      }
      const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
      const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.Scalar.BLOCK_FOLDED ? false : type === Scalar.Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
      if (!value)
        return literal ? "|\n" : ">\n";
      let chomp;
      let endStart;
      for (endStart = value.length; endStart > 0; --endStart) {
        const ch = value[endStart - 1];
        if (ch !== "\n" && ch !== "	" && ch !== " ")
          break;
      }
      let end = value.substring(endStart);
      const endNlPos = end.indexOf("\n");
      if (endNlPos === -1) {
        chomp = "-";
      } else if (value === end || endNlPos !== end.length - 1) {
        chomp = "+";
        if (onChompKeep)
          onChompKeep();
      } else {
        chomp = "";
      }
      if (end) {
        value = value.slice(0, -end.length);
        if (end[end.length - 1] === "\n")
          end = end.slice(0, -1);
        end = end.replace(blockEndNewlines, `$&${indent}`);
      }
      let startWithSpace = false;
      let startEnd;
      let startNlPos = -1;
      for (startEnd = 0; startEnd < value.length; ++startEnd) {
        const ch = value[startEnd];
        if (ch === " ")
          startWithSpace = true;
        else if (ch === "\n")
          startNlPos = startEnd;
        else
          break;
      }
      let start = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
      if (start) {
        value = value.substring(start.length);
        start = start.replace(/\n+/g, `$&${indent}`);
      }
      const indentSize = indent ? "2" : "1";
      let header = (startWithSpace ? indentSize : "") + chomp;
      if (comment) {
        header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
        if (onComment)
          onComment();
      }
      if (!literal) {
        const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
        let literalFallback = false;
        const foldOptions = getFoldOptions(ctx, true);
        if (blockQuote !== "folded" && type !== Scalar.Scalar.BLOCK_FOLDED) {
          foldOptions.onOverflow = () => {
            literalFallback = true;
          };
        }
        const body = foldFlowLines.foldFlowLines(`${start}${foldedValue}${end}`, indent, foldFlowLines.FOLD_BLOCK, foldOptions);
        if (!literalFallback)
          return `>${header}
${indent}${body}`;
      }
      value = value.replace(/\n+/g, `$&${indent}`);
      return `|${header}
${indent}${start}${value}${end}`;
    }
    function plainString(item, ctx, onComment, onChompKeep) {
      const { type, value } = item;
      const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
      if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
        return quotedString(value, ctx);
      }
      if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
        return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
      }
      if (!implicitKey && !inFlow && type !== Scalar.Scalar.PLAIN && value.includes("\n")) {
        return blockString(item, ctx, onComment, onChompKeep);
      }
      if (containsDocumentMarker(value)) {
        if (indent === "") {
          ctx.forceBlockIndent = true;
          return blockString(item, ctx, onComment, onChompKeep);
        } else if (implicitKey && indent === indentStep) {
          return quotedString(value, ctx);
        }
      }
      const str = value.replace(/\n+/g, `$&
${indent}`);
      if (actualString) {
        const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str);
        const { compat, tags } = ctx.doc.schema;
        if (tags.some(test) || compat?.some(test))
          return quotedString(value, ctx);
      }
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function stringifyString(item, ctx, onComment, onChompKeep) {
      const { implicitKey, inFlow } = ctx;
      const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
      let { type } = item;
      if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
        if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
          type = Scalar.Scalar.QUOTE_DOUBLE;
      }
      const _stringify = (_type) => {
        switch (_type) {
          case Scalar.Scalar.BLOCK_FOLDED:
          case Scalar.Scalar.BLOCK_LITERAL:
            return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
          case Scalar.Scalar.QUOTE_DOUBLE:
            return doubleQuotedString(ss.value, ctx);
          case Scalar.Scalar.QUOTE_SINGLE:
            return singleQuotedString(ss.value, ctx);
          case Scalar.Scalar.PLAIN:
            return plainString(ss, ctx, onComment, onChompKeep);
          default:
            return null;
        }
      };
      let res = _stringify(type);
      if (res === null) {
        const { defaultKeyType, defaultStringType } = ctx.options;
        const t = implicitKey && defaultKeyType || defaultStringType;
        res = _stringify(t);
        if (res === null)
          throw new Error(`Unsupported default string type ${t}`);
      }
      return res;
    }
    exports2.stringifyString = stringifyString;
  }
});

// node_modules/yaml/dist/stringify/stringify.js
var require_stringify = __commonJS({
  "node_modules/yaml/dist/stringify/stringify.js"(exports2) {
    "use strict";
    var anchors = require_anchors();
    var identity = require_identity();
    var stringifyComment = require_stringifyComment();
    var stringifyString = require_stringifyString();
    function createStringifyContext(doc, options) {
      const opt = Object.assign({
        blockQuote: true,
        commentString: stringifyComment.stringifyComment,
        defaultKeyType: null,
        defaultStringType: "PLAIN",
        directives: null,
        doubleQuotedAsJSON: false,
        doubleQuotedMinMultiLineLength: 40,
        falseStr: "false",
        flowCollectionPadding: true,
        indentSeq: true,
        lineWidth: 80,
        minContentWidth: 20,
        nullStr: "null",
        simpleKeys: false,
        singleQuote: null,
        trailingComma: false,
        trueStr: "true",
        verifyAliasOrder: true
      }, doc.schema.toStringOptions, options);
      let inFlow;
      switch (opt.collectionStyle) {
        case "block":
          inFlow = false;
          break;
        case "flow":
          inFlow = true;
          break;
        default:
          inFlow = null;
      }
      return {
        anchors: /* @__PURE__ */ new Set(),
        doc,
        flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
        indent: "",
        indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
        inFlow,
        options: opt
      };
    }
    function getTagObject(tags, item) {
      if (item.tag) {
        const match = tags.filter((t) => t.tag === item.tag);
        if (match.length > 0)
          return match.find((t) => t.format === item.format) ?? match[0];
      }
      let tagObj = void 0;
      let obj;
      if (identity.isScalar(item)) {
        obj = item.value;
        let match = tags.filter((t) => t.identify?.(obj));
        if (match.length > 1) {
          const testMatch = match.filter((t) => t.test);
          if (testMatch.length > 0)
            match = testMatch;
        }
        tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
      } else {
        obj = item;
        tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
      }
      if (!tagObj) {
        const name = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
        throw new Error(`Tag not resolved for ${name} value`);
      }
      return tagObj;
    }
    function stringifyProps(node, tagObj, { anchors: anchors$1, doc }) {
      if (!doc.directives)
        return "";
      const props = [];
      const anchor = (identity.isScalar(node) || identity.isCollection(node)) && node.anchor;
      if (anchor && anchors.anchorIsValid(anchor)) {
        anchors$1.add(anchor);
        props.push(`&${anchor}`);
      }
      const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
      if (tag)
        props.push(doc.directives.tagString(tag));
      return props.join(" ");
    }
    function stringify(item, ctx, onComment, onChompKeep) {
      if (identity.isPair(item))
        return item.toString(ctx, onComment, onChompKeep);
      if (identity.isAlias(item)) {
        if (ctx.doc.directives)
          return item.toString(ctx);
        if (ctx.resolvedAliases?.has(item)) {
          throw new TypeError(`Cannot stringify circular structure without alias nodes`);
        } else {
          if (ctx.resolvedAliases)
            ctx.resolvedAliases.add(item);
          else
            ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
          item = item.resolve(ctx.doc);
        }
      }
      let tagObj = void 0;
      const node = identity.isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
      tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
      const props = stringifyProps(node, tagObj, ctx);
      if (props.length > 0)
        ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
      const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str;
      return identity.isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
    }
    exports2.createStringifyContext = createStringifyContext;
    exports2.stringify = stringify;
  }
});

// node_modules/yaml/dist/stringify/stringifyPair.js
var require_stringifyPair = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyPair.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
      const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
      let keyComment = identity.isNode(key) && key.comment || null;
      if (simpleKeys) {
        if (keyComment) {
          throw new Error("With simple keys, key nodes cannot have comments");
        }
        if (identity.isCollection(key) || !identity.isNode(key) && typeof key === "object") {
          const msg = "With simple keys, collection cannot be used as a key value";
          throw new Error(msg);
        }
      }
      let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || identity.isCollection(key) || (identity.isScalar(key) ? key.type === Scalar.Scalar.BLOCK_FOLDED || key.type === Scalar.Scalar.BLOCK_LITERAL : typeof key === "object"));
      ctx = Object.assign({}, ctx, {
        allNullValues: false,
        implicitKey: !explicitKey && (simpleKeys || !allNullValues),
        indent: indent + indentStep
      });
      let keyCommentDone = false;
      let chompKeep = false;
      let str = stringify.stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
      if (!explicitKey && !ctx.inFlow && str.length > 1024) {
        if (simpleKeys)
          throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
        explicitKey = true;
      }
      if (ctx.inFlow) {
        if (allNullValues || value == null) {
          if (keyCommentDone && onComment)
            onComment();
          return str === "" ? "?" : explicitKey ? `? ${str}` : str;
        }
      } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
        str = `? ${str}`;
        if (keyComment && !keyCommentDone) {
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        str = `? ${str}
${indent}:`;
      } else {
        str = `${str}:`;
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
      }
      let vsb, vcb, valueComment;
      if (identity.isNode(value)) {
        vsb = !!value.spaceBefore;
        vcb = value.commentBefore;
        valueComment = value.comment;
      } else {
        vsb = false;
        vcb = null;
        valueComment = null;
        if (value && typeof value === "object")
          value = doc.createNode(value);
      }
      ctx.implicitKey = false;
      if (!explicitKey && !keyComment && identity.isScalar(value))
        ctx.indentAtStart = str.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws = " ";
      if (keyComment || vsb || vcb) {
        ws = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws === "\n" && valueComment)
            ws = "\n\n";
        } else {
          ws += `
${ctx.indent}`;
        }
      } else if (!explicitKey && identity.isCollection(value)) {
        const vs0 = valueStr[0];
        const nl0 = valueStr.indexOf("\n");
        const hasNewline = nl0 !== -1;
        const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
        if (hasNewline || !flow) {
          let hasPropsLine = false;
          if (hasNewline && (vs0 === "&" || vs0 === "!")) {
            let sp0 = valueStr.indexOf(" ");
            if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
              sp0 = valueStr.indexOf(" ", sp0 + 1);
            }
            if (sp0 === -1 || nl0 < sp0)
              hasPropsLine = true;
          }
          if (!hasPropsLine)
            ws = `
${ctx.indent}`;
        }
      } else if (valueStr === "" || valueStr[0] === "\n") {
        ws = "";
      }
      str += ws + valueStr;
      if (ctx.inFlow) {
        if (valueCommentDone && onComment)
          onComment();
      } else if (valueComment && !valueCommentDone) {
        str += stringifyComment.lineComment(str, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str;
    }
    exports2.stringifyPair = stringifyPair;
  }
});

// node_modules/yaml/dist/log.js
var require_log = __commonJS({
  "node_modules/yaml/dist/log.js"(exports2) {
    "use strict";
    var node_process = require("process");
    function debug(logLevel, ...messages) {
      if (logLevel === "debug")
        console.log(...messages);
    }
    function warn(logLevel, warning) {
      if (logLevel === "debug" || logLevel === "warn") {
        if (typeof node_process.emitWarning === "function")
          node_process.emitWarning(warning);
        else
          console.warn(warning);
      }
    }
    exports2.debug = debug;
    exports2.warn = warn;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/merge.js
var require_merge = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/merge.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var MERGE_KEY = "<<";
    var merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar.Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    var isMergeKey = (ctx, key) => (merge.identify(key) || identity.isScalar(key) && (!key.type || key.type === Scalar.Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
    function addMergeToJSMap(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (identity.isSeq(source))
        for (const it of source.items)
          mergeValue(ctx, map, it);
      else if (Array.isArray(source))
        for (const it of source)
          mergeValue(ctx, map, it);
      else
        mergeValue(ctx, map, source);
    }
    function mergeValue(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (!identity.isMap(source))
        throw new Error("Merge sources must be maps or map aliases");
      const srcMap = source.toJSON(null, ctx, Map);
      for (const [key, value2] of srcMap) {
        if (map instanceof Map) {
          if (!map.has(key))
            map.set(key, value2);
        } else if (map instanceof Set) {
          map.add(key);
        } else if (!Object.prototype.hasOwnProperty.call(map, key)) {
          Object.defineProperty(map, key, {
            value: value2,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
      return map;
    }
    function resolveAliasValue(ctx, value) {
      return ctx && identity.isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
    }
    exports2.addMergeToJSMap = addMergeToJSMap;
    exports2.isMergeKey = isMergeKey;
    exports2.merge = merge;
  }
});

// node_modules/yaml/dist/nodes/addPairToJSMap.js
var require_addPairToJSMap = __commonJS({
  "node_modules/yaml/dist/nodes/addPairToJSMap.js"(exports2) {
    "use strict";
    var log = require_log();
    var merge = require_merge();
    var stringify = require_stringify();
    var identity = require_identity();
    var toJS = require_toJS();
    function addPairToJSMap(ctx, map, { key, value }) {
      if (identity.isNode(key) && key.addToJSMap)
        key.addToJSMap(ctx, map, value);
      else if (merge.isMergeKey(ctx, key))
        merge.addMergeToJSMap(ctx, map, value);
      else {
        const jsKey = toJS.toJS(key, "", ctx);
        if (map instanceof Map) {
          map.set(jsKey, toJS.toJS(value, jsKey, ctx));
        } else if (map instanceof Set) {
          map.add(jsKey);
        } else {
          const stringKey = stringifyKey(key, jsKey, ctx);
          const jsValue = toJS.toJS(value, stringKey, ctx);
          if (stringKey in map)
            Object.defineProperty(map, stringKey, {
              value: jsValue,
              writable: true,
              enumerable: true,
              configurable: true
            });
          else
            map[stringKey] = jsValue;
        }
      }
      return map;
    }
    function stringifyKey(key, jsKey, ctx) {
      if (jsKey === null)
        return "";
      if (typeof jsKey !== "object")
        return String(jsKey);
      if (identity.isNode(key) && ctx?.doc) {
        const strCtx = stringify.createStringifyContext(ctx.doc, {});
        strCtx.anchors = /* @__PURE__ */ new Set();
        for (const node of ctx.anchors.keys())
          strCtx.anchors.add(node.anchor);
        strCtx.inFlow = true;
        strCtx.inStringifyKey = true;
        const strKey = key.toString(strCtx);
        if (!ctx.mapKeyWarned) {
          let jsonStr = JSON.stringify(strKey);
          if (jsonStr.length > 40)
            jsonStr = jsonStr.substring(0, 36) + '..."';
          log.warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
          ctx.mapKeyWarned = true;
        }
        return strKey;
      }
      return JSON.stringify(jsKey);
    }
    exports2.addPairToJSMap = addPairToJSMap;
  }
});

// node_modules/yaml/dist/nodes/Pair.js
var require_Pair = __commonJS({
  "node_modules/yaml/dist/nodes/Pair.js"(exports2) {
    "use strict";
    var createNode = require_createNode();
    var stringifyPair = require_stringifyPair();
    var addPairToJSMap = require_addPairToJSMap();
    var identity = require_identity();
    function createPair(key, value, ctx) {
      const k = createNode.createNode(key, void 0, ctx);
      const v = createNode.createNode(value, void 0, ctx);
      return new Pair(k, v);
    }
    var Pair = class _Pair {
      constructor(key, value = null) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.PAIR });
        this.key = key;
        this.value = value;
      }
      clone(schema) {
        let { key, value } = this;
        if (identity.isNode(key))
          key = key.clone(schema);
        if (identity.isNode(value))
          value = value.clone(schema);
        return new _Pair(key, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap.addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair.stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
    exports2.Pair = Pair;
    exports2.createPair = createPair;
  }
});

// node_modules/yaml/dist/stringify/stringifyCollection.js
var require_stringifyCollection = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyCollection.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyCollection(collection, ctx, options) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify2 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify2(collection, ctx, options);
    }
    function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
      const { indent, options: { commentString } } = ctx;
      const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
      let chompKeep = false;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment2 = null;
        if (identity.isNode(item)) {
          if (!chompKeep && item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
          if (item.comment)
            comment2 = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (!chompKeep && ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
          }
        }
        chompKeep = false;
        let str2 = stringify.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str2 += stringifyComment.lineComment(str2, itemIndent, commentString(comment2));
        if (chompKeep && comment2)
          chompKeep = false;
        lines.push(blockItemPrefix + str2);
      }
      let str;
      if (lines.length === 0) {
        str = flowChars.start + flowChars.end;
      } else {
        str = lines[0];
        for (let i = 1; i < lines.length; ++i) {
          const line = lines[i];
          str += line ? `
${indent}${line}` : "\n";
        }
      }
      if (comment) {
        str += "\n" + stringifyComment.indentComment(commentString(comment), indent);
        if (onComment)
          onComment();
      } else if (chompKeep && onChompKeep)
        onChompKeep();
      return str;
    }
    function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
      const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
      itemIndent += indentStep;
      const itemCtx = Object.assign({}, ctx, {
        indent: itemIndent,
        inFlow: true,
        type: null
      });
      let reqNewline = false;
      let linesAtValue = 0;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment = null;
        if (identity.isNode(item)) {
          if (item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, false);
          if (item.comment)
            comment = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, false);
            if (ik.comment)
              reqNewline = true;
          }
          const iv = identity.isNode(item.value) ? item.value : null;
          if (iv) {
            if (iv.comment)
              comment = iv.comment;
            if (iv.commentBefore)
              reqNewline = true;
          } else if (item.value == null && ik?.comment) {
            comment = ik.comment;
          }
        }
        if (comment)
          reqNewline = true;
        let str = stringify.stringify(item, itemCtx, () => comment = null);
        reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
        if (i < items.length - 1) {
          str += ",";
        } else if (ctx.options.trailingComma) {
          if (ctx.options.lineWidth > 0) {
            reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
          }
          if (reqNewline) {
            str += ",";
          }
        }
        if (comment)
          str += stringifyComment.lineComment(str, itemIndent, commentString(comment));
        lines.push(str);
        linesAtValue = lines.length;
      }
      const { start, end } = flowChars;
      if (lines.length === 0) {
        return start + end;
      } else {
        if (!reqNewline) {
          const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
          reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
        }
        if (reqNewline) {
          let str = start;
          for (const line of lines)
            str += line ? `
${indentStep}${indent}${line}` : "\n";
          return `${str}
${indent}${end}`;
        } else {
          return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
        }
      }
    }
    function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
      if (comment && chompKeep)
        comment = comment.replace(/^\n+/, "");
      if (comment) {
        const ic = stringifyComment.indentComment(commentString(comment), indent);
        lines.push(ic.trimStart());
      }
    }
    exports2.stringifyCollection = stringifyCollection;
  }
});

// node_modules/yaml/dist/nodes/YAMLMap.js
var require_YAMLMap = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLMap.js"(exports2) {
    "use strict";
    var stringifyCollection = require_stringifyCollection();
    var addPairToJSMap = require_addPairToJSMap();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    function findPair(items, key) {
      const k = identity.isScalar(key) ? key.value : key;
      for (const it of items) {
        if (identity.isPair(it)) {
          if (it.key === key || it.key === k)
            return it;
          if (identity.isScalar(it.key) && it.key.value === k)
            return it;
        }
      }
      return void 0;
    }
    var YAMLMap = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema) {
        super(identity.MAP, schema);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema, obj, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map = new this(schema);
        const add = (key, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj, key, value);
          else if (Array.isArray(replacer) && !replacer.includes(key))
            return;
          if (value !== void 0 || keepUndefined)
            map.items.push(Pair.createPair(key, value, ctx));
        };
        if (obj instanceof Map) {
          for (const [key, value] of obj)
            add(key, value);
        } else if (obj && typeof obj === "object") {
          for (const key of Object.keys(obj))
            add(key, obj[key]);
        }
        if (typeof schema.sortMapEntries === "function") {
          map.items.sort(schema.sortMapEntries);
        }
        return map;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (identity.isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair.Pair(pair, pair?.value);
        } else
          _pair = new Pair.Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (identity.isScalar(prev.value) && Scalar.isScalarValue(_pair.value))
            prev.value.value = _pair.value;
          else
            prev.value = _pair.value;
        } else if (sortEntries) {
          const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
          if (i === -1)
            this.items.push(_pair);
          else
            this.items.splice(i, 0, _pair);
        } else {
          this.items.push(_pair);
        }
      }
      delete(key) {
        const it = findPair(this.items, key);
        if (!it)
          return false;
        const del = this.items.splice(this.items.indexOf(it), 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const it = findPair(this.items, key);
        const node = it?.value;
        return (!keepScalar && identity.isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key) {
        return !!findPair(this.items, key);
      }
      set(key, value) {
        this.add(new Pair.Pair(key, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const item of this.items)
          addPairToJSMap.addPairToJSMap(ctx, map, item);
        return map;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!identity.isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
    exports2.YAMLMap = YAMLMap;
    exports2.findPair = findPair;
  }
});

// node_modules/yaml/dist/schema/common/map.js
var require_map = __commonJS({
  "node_modules/yaml/dist/schema/common/map.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var YAMLMap = require_YAMLMap();
    var map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap.YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!identity.isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema, obj, ctx) => YAMLMap.YAMLMap.from(schema, obj, ctx)
    };
    exports2.map = map;
  }
});

// node_modules/yaml/dist/nodes/YAMLSeq.js
var require_YAMLSeq = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLSeq.js"(exports2) {
    "use strict";
    var createNode = require_createNode();
    var stringifyCollection = require_stringifyCollection();
    var Collection = require_Collection();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var toJS = require_toJS();
    var YAMLSeq = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema) {
        super(identity.SEQ, schema);
        this.items = [];
      }
      add(value) {
        this.items.push(value);
      }
      /**
       * Removes a value from the collection.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       *
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return false;
        const del = this.items.splice(idx, 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return void 0;
        const it = this.items[idx];
        return !keepScalar && identity.isScalar(it) ? it.value : it;
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       */
      has(key) {
        const idx = asItemIndex(key);
        return typeof idx === "number" && idx < this.items.length;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       *
       * If `key` does not contain a representation of an integer, this will throw.
       * It may be wrapped in a `Scalar`.
       */
      set(key, value) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          throw new Error(`Expected a valid index, not ${key}.`);
        const prev = this.items[idx];
        if (identity.isScalar(prev) && Scalar.isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq);
        let i = 0;
        for (const item of this.items)
          seq.push(toJS.toJS(item, String(i++), ctx));
        return seq;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema, obj, ctx) {
        const { replacer } = ctx;
        const seq = new this(schema);
        if (obj && Symbol.iterator in Object(obj)) {
          let i = 0;
          for (let it of obj) {
            if (typeof replacer === "function") {
              const key = obj instanceof Set ? it : String(i++);
              it = replacer.call(obj, key, it);
            }
            seq.items.push(createNode.createNode(it, void 0, ctx));
          }
        }
        return seq;
      }
    };
    function asItemIndex(key) {
      let idx = identity.isScalar(key) ? key.value : key;
      if (idx && typeof idx === "string")
        idx = Number(idx);
      return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
    }
    exports2.YAMLSeq = YAMLSeq;
  }
});

// node_modules/yaml/dist/schema/common/seq.js
var require_seq = __commonJS({
  "node_modules/yaml/dist/schema/common/seq.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var YAMLSeq = require_YAMLSeq();
    var seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq.YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!identity.isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema, obj, ctx) => YAMLSeq.YAMLSeq.from(schema, obj, ctx)
    };
    exports2.seq = seq;
  }
});

// node_modules/yaml/dist/schema/common/string.js
var require_string = __commonJS({
  "node_modules/yaml/dist/schema/common/string.js"(exports2) {
    "use strict";
    var stringifyString = require_stringifyString();
    var string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str) => str,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString.stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
    exports2.string = string;
  }
});

// node_modules/yaml/dist/schema/common/null.js
var require_null = __commonJS({
  "node_modules/yaml/dist/schema/common/null.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar.Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar.Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
    exports2.nullTag = nullTag;
  }
});

// node_modules/yaml/dist/schema/core/bool.js
var require_bool = __commonJS({
  "node_modules/yaml/dist/schema/core/bool.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str) => new Scalar.Scalar(str[0] === "t" || str[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
    exports2.boolTag = boolTag;
  }
});

// node_modules/yaml/dist/stringify/stringifyNumber.js
var require_stringifyNumber = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyNumber.js"(exports2) {
    "use strict";
    function stringifyNumber({ format, minFractionDigits, tag, value }) {
      if (typeof value === "bigint")
        return String(value);
      const num = typeof value === "number" ? value : Number(value);
      if (!isFinite(num))
        return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
      let n = Object.is(value, -0) ? "-0" : JSON.stringify(value);
      if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n) && !n.includes("e")) {
        let i = n.indexOf(".");
        if (i < 0) {
          i = n.length;
          n += ".";
        }
        let d = minFractionDigits - (n.length - i - 1);
        while (d-- > 0)
          n += "0";
      }
      return n;
    }
    exports2.stringifyNumber = stringifyNumber;
  }
});

// node_modules/yaml/dist/schema/core/float.js
var require_float = __commonJS({
  "node_modules/yaml/dist/schema/core/float.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str));
        const dot = str.indexOf(".");
        if (dot !== -1 && str[str.length - 1] === "0")
          node.minFractionDigits = str.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports2.float = float;
    exports2.floatExp = floatExp;
    exports2.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/core/int.js
var require_int = __commonJS({
  "node_modules/yaml/dist/schema/core/int.js"(exports2) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    var intResolve = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value) && value >= 0)
        return prefix + value.toString(radix);
      return stringifyNumber.stringifyNumber(node);
    }
    var intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 8, opt),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports2.int = int;
    exports2.intHex = intHex;
    exports2.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/core/schema.js
var require_schema = __commonJS({
  "node_modules/yaml/dist/schema/core/schema.js"(exports2) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.boolTag,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float
    ];
    exports2.schema = schema;
  }
});

// node_modules/yaml/dist/schema/json/schema.js
var require_schema2 = __commonJS({
  "node_modules/yaml/dist/schema/json/schema.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var map = require_map();
    var seq = require_seq();
    function intIdentify(value) {
      return typeof value === "bigint" || Number.isInteger(value);
    }
    var stringifyJSON = ({ value }) => JSON.stringify(value);
    var jsonScalars = [
      {
        identify: (value) => typeof value === "string",
        default: true,
        tag: "tag:yaml.org,2002:str",
        resolve: (str) => str,
        stringify: stringifyJSON
      },
      {
        identify: (value) => value == null,
        createNode: () => new Scalar.Scalar(null),
        default: true,
        tag: "tag:yaml.org,2002:null",
        test: /^null$/,
        resolve: () => null,
        stringify: stringifyJSON
      },
      {
        identify: (value) => typeof value === "boolean",
        default: true,
        tag: "tag:yaml.org,2002:bool",
        test: /^true$|^false$/,
        resolve: (str) => str === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
        stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str) => parseFloat(str),
        stringify: stringifyJSON
      }
    ];
    var jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
        return str;
      }
    };
    var schema = [map.map, seq.seq].concat(jsonScalars, jsonError);
    exports2.schema = schema;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/binary.js
var require_binary = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/binary.js"(exports2) {
    "use strict";
    var node_buffer = require("buffer");
    var Scalar = require_Scalar();
    var stringifyString = require_stringifyString();
    var binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof node_buffer.Buffer === "function") {
          return node_buffer.Buffer.from(src, "base64");
        } else if (typeof atob === "function") {
          const str = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str.length);
          for (let i = 0; i < str.length; ++i)
            buffer[i] = str.charCodeAt(i);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str;
        if (typeof node_buffer.Buffer === "function") {
          str = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s = "";
          for (let i = 0; i < buf.length; ++i)
            s += String.fromCharCode(buf[i]);
          str = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n = Math.ceil(str.length / lineWidth);
          const lines = new Array(n);
          for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
            lines[i] = str.substr(o, lineWidth);
          }
          str = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str }, ctx, onComment, onChompKeep);
      }
    };
    exports2.binary = binary;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/pairs.js
var require_pairs = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/pairs.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLSeq = require_YAMLSeq();
    function resolvePairs(seq, onError) {
      if (identity.isSeq(seq)) {
        for (let i = 0; i < seq.items.length; ++i) {
          let item = seq.items[i];
          if (identity.isPair(item))
            continue;
          else if (identity.isMap(item)) {
            if (item.items.length > 1)
              onError("Each pair must have its own sequence indicator");
            const pair = item.items[0] || new Pair.Pair(new Scalar.Scalar(null));
            if (item.commentBefore)
              pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
            if (item.comment) {
              const cn = pair.value ?? pair.key;
              cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
            }
            item = pair;
          }
          seq.items[i] = identity.isPair(item) ? item : new Pair.Pair(item);
        }
      } else
        onError("Expected a sequence for this tag");
      return seq;
    }
    function createPairs(schema, iterable, ctx) {
      const { replacer } = ctx;
      const pairs2 = new YAMLSeq.YAMLSeq(schema);
      pairs2.tag = "tag:yaml.org,2002:pairs";
      let i = 0;
      if (iterable && Symbol.iterator in Object(iterable))
        for (let it of iterable) {
          if (typeof replacer === "function")
            it = replacer.call(iterable, String(i++), it);
          let key, value;
          if (Array.isArray(it)) {
            if (it.length === 2) {
              key = it[0];
              value = it[1];
            } else
              throw new TypeError(`Expected [key, value] tuple: ${it}`);
          } else if (it && it instanceof Object) {
            const keys = Object.keys(it);
            if (keys.length === 1) {
              key = keys[0];
              value = it[key];
            } else {
              throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
            }
          } else {
            key = it;
          }
          pairs2.items.push(Pair.createPair(key, value, ctx));
        }
      return pairs2;
    }
    var pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
    exports2.createPairs = createPairs;
    exports2.pairs = pairs;
    exports2.resolvePairs = resolvePairs;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/omap.js
var require_omap = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/omap.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var toJS = require_toJS();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var pairs = require_pairs();
    var YAMLOMap = class _YAMLOMap extends YAMLSeq.YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap.YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap.YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap.YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap.YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap.YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const pair of this.items) {
          let key, value;
          if (identity.isPair(pair)) {
            key = toJS.toJS(pair.key, "", ctx);
            value = toJS.toJS(pair.value, key, ctx);
          } else {
            key = toJS.toJS(pair, "", ctx);
          }
          if (map.has(key))
            throw new Error("Ordered maps must not include duplicate keys");
          map.set(key, value);
        }
        return map;
      }
      static from(schema, iterable, ctx) {
        const pairs$1 = pairs.createPairs(schema, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs$1.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    var omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq, onError) {
        const pairs$1 = pairs.resolvePairs(seq, onError);
        const seenKeys = [];
        for (const { key } of pairs$1.items) {
          if (identity.isScalar(key)) {
            if (seenKeys.includes(key.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key.value}`);
            } else {
              seenKeys.push(key.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs$1);
      },
      createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
    };
    exports2.YAMLOMap = YAMLOMap;
    exports2.omap = omap;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/bool.js
var require_bool2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/bool.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    function boolStringify({ value, source }, ctx) {
      const boolObj = value ? trueTag : falseTag;
      if (source && boolObj.test.test(source))
        return source;
      return value ? ctx.options.trueStr : ctx.options.falseStr;
    }
    var trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar.Scalar(true),
      stringify: boolStringify
    };
    var falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar.Scalar(false),
      stringify: boolStringify
    };
    exports2.falseTag = falseTag;
    exports2.trueTag = trueTag;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/float.js
var require_float2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/float.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str.replace(/_/g, "")),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str.replace(/_/g, "")));
        const dot = str.indexOf(".");
        if (dot !== -1) {
          const f = str.substring(dot + 1).replace(/_/g, "");
          if (f[f.length - 1] === "0")
            node.minFractionDigits = f.length;
        }
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports2.float = float;
    exports2.floatExp = floatExp;
    exports2.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/int.js
var require_int2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/int.js"(exports2) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    function intResolve(str, offset, radix, { intAsBigInt }) {
      const sign = str[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str = str.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str = `0b${str}`;
            break;
          case 8:
            str = `0o${str}`;
            break;
          case 16:
            str = `0x${str}`;
            break;
        }
        const n2 = BigInt(str);
        return sign === "-" ? BigInt(-1) * n2 : n2;
      }
      const n = parseInt(str, radix);
      return sign === "-" ? -1 * n : n;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str = value.toString(radix);
        return value < 0 ? "-" + prefix + str.substr(1) : prefix + str;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 2, opt),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 1, 8, opt),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports2.int = int;
    exports2.intBin = intBin;
    exports2.intHex = intHex;
    exports2.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/set.js
var require_set = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/set.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSet = class _YAMLSet extends YAMLMap.YAMLMap {
      constructor(schema) {
        super(schema);
        this.tag = _YAMLSet.tag;
      }
      add(key) {
        let pair;
        if (identity.isPair(key))
          pair = key;
        else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
          pair = new Pair.Pair(key.key, null);
        else
          pair = new Pair.Pair(key, null);
        const prev = YAMLMap.findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key, keepPair) {
        const pair = YAMLMap.findPair(this.items, key);
        return !keepPair && identity.isPair(pair) ? identity.isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = YAMLMap.findPair(this.items, key);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair.Pair(key));
        }
      }
      toJSON(_, ctx) {
        return super.toJSON(_, ctx, Set);
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        if (this.hasAllNullValues(true))
          return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
        else
          throw new Error("Set items must all have null values");
      }
      static from(schema, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(Pair.createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    var set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
      resolve(map, onError) {
        if (identity.isMap(map)) {
          if (map.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map;
      }
    };
    exports2.YAMLSet = YAMLSet;
    exports2.set = set;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/timestamp.js"(exports2) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    function parseSexagesimal(str, asBigInt) {
      const sign = str[0];
      const parts = sign === "-" || sign === "+" ? str.substring(1) : str;
      const num = (n) => asBigInt ? BigInt(n) : Number(n);
      const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
      return sign === "-" ? num(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num = (n) => n;
      if (typeof value === "bigint")
        num = (n) => BigInt(n);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num(-1);
      }
      const _60 = num(60);
      const parts = [value % _60];
      if (value < 60) {
        parts.unshift(0);
      } else {
        value = (value - parts[0]) / _60;
        parts.unshift(value % _60);
        if (value >= 60) {
          value = (value - parts[0]) / _60;
          parts.unshift(value);
        }
      }
      return sign + parts.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
    }
    var intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str) => parseSexagesimal(str, false),
      stringify: stringifySexagesimal
    };
    var timestamp = {
      identify: (value) => value instanceof Date,
      default: true,
      tag: "tag:yaml.org,2002:timestamp",
      // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
      // may be omitted altogether, resulting in a date format. In such a case, the time part is
      // assumed to be 00:00:00Z (start of day, UTC).
      test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
      resolve(str) {
        const match = str.match(timestamp.test);
        if (!match)
          throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
        const [, year, month, day, hour, minute, second] = match.map(Number);
        const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
        let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
        const tz = match[8];
        if (tz && tz !== "Z") {
          let d = parseSexagesimal(tz, false);
          if (Math.abs(d) < 30)
            d *= 60;
          date -= 6e4 * d;
        }
        return new Date(date);
      },
      stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
    };
    exports2.floatTime = floatTime;
    exports2.intTime = intTime;
    exports2.timestamp = timestamp;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/schema.js
var require_schema3 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/schema.js"(exports2) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var binary = require_binary();
    var bool = require_bool2();
    var float = require_float2();
    var int = require_int2();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var set = require_set();
    var timestamp = require_timestamp();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.trueTag,
      bool.falseTag,
      int.intBin,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float,
      binary.binary,
      merge.merge,
      omap.omap,
      pairs.pairs,
      set.set,
      timestamp.intTime,
      timestamp.floatTime,
      timestamp.timestamp
    ];
    exports2.schema = schema;
  }
});

// node_modules/yaml/dist/schema/tags.js
var require_tags = __commonJS({
  "node_modules/yaml/dist/schema/tags.js"(exports2) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = require_schema();
    var schema$1 = require_schema2();
    var binary = require_binary();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var schema$2 = require_schema3();
    var set = require_set();
    var timestamp = require_timestamp();
    var schemas = /* @__PURE__ */ new Map([
      ["core", schema.schema],
      ["failsafe", [map.map, seq.seq, string.string]],
      ["json", schema$1.schema],
      ["yaml11", schema$2.schema],
      ["yaml-1.1", schema$2.schema]
    ]);
    var tagsByName = {
      binary: binary.binary,
      bool: bool.boolTag,
      float: float.float,
      floatExp: float.floatExp,
      floatNaN: float.floatNaN,
      floatTime: timestamp.floatTime,
      int: int.int,
      intHex: int.intHex,
      intOct: int.intOct,
      intTime: timestamp.intTime,
      map: map.map,
      merge: merge.merge,
      null: _null.nullTag,
      omap: omap.omap,
      pairs: pairs.pairs,
      seq: seq.seq,
      set: set.set,
      timestamp: timestamp.timestamp
    };
    var coreKnownTags = {
      "tag:yaml.org,2002:binary": binary.binary,
      "tag:yaml.org,2002:merge": merge.merge,
      "tag:yaml.org,2002:omap": omap.omap,
      "tag:yaml.org,2002:pairs": pairs.pairs,
      "tag:yaml.org,2002:set": set.set,
      "tag:yaml.org,2002:timestamp": timestamp.timestamp
    };
    function getTags(customTags, schemaName, addMergeTag) {
      const schemaTags = schemas.get(schemaName);
      if (schemaTags && !customTags) {
        return addMergeTag && !schemaTags.includes(merge.merge) ? schemaTags.concat(merge.merge) : schemaTags.slice();
      }
      let tags = schemaTags;
      if (!tags) {
        if (Array.isArray(customTags))
          tags = [];
        else {
          const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
        }
      }
      if (Array.isArray(customTags)) {
        for (const tag of customTags)
          tags = tags.concat(tag);
      } else if (typeof customTags === "function") {
        tags = customTags(tags.slice());
      }
      if (addMergeTag)
        tags = tags.concat(merge.merge);
      return tags.reduce((tags2, tag) => {
        const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
        if (!tagObj) {
          const tagName = JSON.stringify(tag);
          const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
        }
        if (!tags2.includes(tagObj))
          tags2.push(tagObj);
        return tags2;
      }, []);
    }
    exports2.coreKnownTags = coreKnownTags;
    exports2.getTags = getTags;
  }
});

// node_modules/yaml/dist/schema/Schema.js
var require_Schema = __commonJS({
  "node_modules/yaml/dist/schema/Schema.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var map = require_map();
    var seq = require_seq();
    var string = require_string();
    var tags = require_tags();
    var sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    var Schema = class _Schema {
      constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? tags.getTags(compat, "compat") : compat ? tags.getTags(null, compat) : null;
        this.name = typeof schema === "string" && schema || "core";
        this.knownTags = resolveKnownTags ? tags.coreKnownTags : {};
        this.tags = tags.getTags(customTags, this.name, merge);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, identity.MAP, { value: map.map });
        Object.defineProperty(this, identity.SCALAR, { value: string.string });
        Object.defineProperty(this, identity.SEQ, { value: seq.seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy.tags = this.tags.slice();
        return copy;
      }
    };
    exports2.Schema = Schema;
  }
});

// node_modules/yaml/dist/stringify/stringifyDocument.js
var require_stringifyDocument = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyDocument.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyDocument(doc, options) {
      const lines = [];
      let hasDirectives = options.directives === true;
      if (options.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify.createStringifyContext(doc, options);
      const { commentString } = ctx.options;
      if (doc.commentBefore) {
        if (lines.length !== 1)
          lines.unshift("");
        const cs = commentString(doc.commentBefore);
        lines.unshift(stringifyComment.indentComment(cs, ""));
      }
      let chompKeep = false;
      let contentComment = null;
      if (doc.contents) {
        if (identity.isNode(doc.contents)) {
          if (doc.contents.spaceBefore && hasDirectives)
            lines.push("");
          if (doc.contents.commentBefore) {
            const cs = commentString(doc.contents.commentBefore);
            lines.push(stringifyComment.indentComment(cs, ""));
          }
          ctx.forceBlockIndent = !!doc.comment;
          contentComment = doc.contents.comment;
        }
        const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
        let body = stringify.stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
        if (contentComment)
          body += stringifyComment.lineComment(body, "", commentString(contentComment));
        if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
          lines[lines.length - 1] = `--- ${body}`;
        } else
          lines.push(body);
      } else {
        lines.push(stringify.stringify(doc.contents, ctx));
      }
      if (doc.directives?.docEnd) {
        if (doc.comment) {
          const cs = commentString(doc.comment);
          if (cs.includes("\n")) {
            lines.push("...");
            lines.push(stringifyComment.indentComment(cs, ""));
          } else {
            lines.push(`... ${cs}`);
          }
        } else {
          lines.push("...");
        }
      } else {
        let dc = doc.comment;
        if (dc && chompKeep)
          dc = dc.replace(/^\n+/, "");
        if (dc) {
          if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
            lines.push("");
          lines.push(stringifyComment.indentComment(commentString(dc), ""));
        }
      }
      return lines.join("\n") + "\n";
    }
    exports2.stringifyDocument = stringifyDocument;
  }
});

// node_modules/yaml/dist/doc/Document.js
var require_Document = __commonJS({
  "node_modules/yaml/dist/doc/Document.js"(exports2) {
    "use strict";
    var Alias = require_Alias();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var toJS = require_toJS();
    var Schema = require_Schema();
    var stringifyDocument = require_stringifyDocument();
    var anchors = require_anchors();
    var applyReviver = require_applyReviver();
    var createNode = require_createNode();
    var directives = require_directives();
    var Document = class _Document {
      constructor(value, replacer, options) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const opt = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options);
        this.options = opt;
        let { version } = opt;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version });
        this.setSchema(version, options);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy = Object.create(_Document.prototype, {
          [identity.NODE_TYPE]: { value: identity.DOC }
        });
        copy.commentBefore = this.commentBefore;
        copy.comment = this.comment;
        copy.errors = this.errors.slice();
        copy.warnings = this.warnings.slice();
        copy.options = Object.assign({}, this.options);
        if (this.directives)
          copy.directives = this.directives.clone();
        copy.schema = this.schema.clone();
        copy.contents = identity.isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name) {
        if (!node.anchor) {
          const prev = anchors.anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name || prev.has(name) ? anchors.findNewAnchor(name || "a", prev) : name;
        }
        return new Alias.Alias(node.anchor);
      }
      createNode(value, replacer, options) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
        const { onAnchor, setAnchors, sourceObjects } = anchors.createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode.createNode(value, tag, ctx);
        if (flow && identity.isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key, value, options = {}) {
        const k = this.createNode(key, null, options);
        const v = this.createNode(value, null, options);
        return new Pair.Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        return assertCollection(this.contents) ? this.contents.delete(key) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        if (Collection.isEmptyPath(path)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key, keepScalar) {
        return identity.isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        if (Collection.isEmptyPath(path))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key) {
        return identity.isCollection(this.contents) ? this.contents.has(key) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path) {
        if (Collection.isEmptyPath(path))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key, value) {
        if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, [key], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        if (Collection.isEmptyPath(path)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options = {}) {
        if (typeof version === "number")
          version = String(version);
        let opt;
        switch (version) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new directives.Directives({ version: "1.1" });
            opt = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version;
            else
              this.directives = new directives.Directives({ version });
            opt = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt = null;
            break;
          default: {
            const sv = JSON.stringify(version);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options.schema instanceof Object)
          this.schema = options.schema;
        else if (opt)
          this.schema = new Schema.Schema(Object.assign(opt, options));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
          const s = JSON.stringify(options.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument.stringifyDocument(this, options);
      }
    };
    function assertCollection(contents) {
      if (identity.isCollection(contents))
        return true;
      throw new Error("Expected a YAML collection as document contents");
    }
    exports2.Document = Document;
  }
});

// node_modules/yaml/dist/errors.js
var require_errors = __commonJS({
  "node_modules/yaml/dist/errors.js"(exports2) {
    "use strict";
    var YAMLError = class extends Error {
      constructor(name, pos, code, message) {
        super();
        this.name = name;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    var YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    var YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    var prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "\u2026" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "\u2026";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "\u2026\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
    exports2.YAMLError = YAMLError;
    exports2.YAMLParseError = YAMLParseError;
    exports2.YAMLWarning = YAMLWarning;
    exports2.prettifyError = prettifyError;
  }
});

// node_modules/yaml/dist/compose/resolve-props.js
var require_resolve_props = __commonJS({
  "node_modules/yaml/dist/compose/resolve-props.js"(exports2) {
    "use strict";
    function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
      let spaceBefore = false;
      let atNewline = startOnNewline;
      let hasSpace = startOnNewline;
      let comment = "";
      let commentSep = "";
      let hasNewline = false;
      let reqSpace = false;
      let tab = null;
      let anchor = null;
      let tag = null;
      let newlineAfterProp = null;
      let comma = null;
      let found = null;
      let start = null;
      for (const token of tokens) {
        if (reqSpace) {
          if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
            onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
          reqSpace = false;
        }
        if (tab) {
          if (atNewline && token.type !== "comment" && token.type !== "newline") {
            onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
          }
          tab = null;
        }
        switch (token.type) {
          case "space":
            if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
              tab = token;
            }
            hasSpace = true;
            break;
          case "comment": {
            if (!hasSpace)
              onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
            const cb = token.source.substring(1) || " ";
            if (!comment)
              comment = cb;
            else
              comment += commentSep + cb;
            commentSep = "";
            atNewline = false;
            break;
          }
          case "newline":
            if (atNewline) {
              if (comment)
                comment += token.source;
              else if (!found || indicator !== "seq-item-ind")
                spaceBefore = true;
            } else
              commentSep += token.source;
            atNewline = true;
            hasNewline = true;
            if (anchor || tag)
              newlineAfterProp = token;
            hasSpace = true;
            break;
          case "anchor":
            if (anchor)
              onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
            if (token.source.endsWith(":"))
              onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
            anchor = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          case "tag": {
            if (tag)
              onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
            tag = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          }
          case indicator:
            if (anchor || tag)
              onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
            if (found)
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
            found = token;
            atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
            hasSpace = false;
            break;
          case "comma":
            if (flow) {
              if (comma)
                onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
              comma = token;
              atNewline = false;
              hasSpace = false;
              break;
            }
          // else fallthrough
          default:
            onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
            atNewline = false;
            hasSpace = false;
        }
      }
      const last = tokens[tokens.length - 1];
      const end = last ? last.offset + last.source.length : offset;
      if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
        onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      return {
        comma,
        found,
        spaceBefore,
        comment,
        hasNewline,
        anchor,
        tag,
        newlineAfterProp,
        end,
        start: start ?? end
      };
    }
    exports2.resolveProps = resolveProps;
  }
});

// node_modules/yaml/dist/compose/util-contains-newline.js
var require_util_contains_newline = __commonJS({
  "node_modules/yaml/dist/compose/util-contains-newline.js"(exports2) {
    "use strict";
    function containsNewline(key) {
      if (!key)
        return null;
      switch (key.type) {
        case "alias":
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          if (key.source.includes("\n"))
            return true;
          if (key.end) {
            for (const st of key.end)
              if (st.type === "newline")
                return true;
          }
          return false;
        case "flow-collection":
          for (const it of key.items) {
            for (const st of it.start)
              if (st.type === "newline")
                return true;
            if (it.sep) {
              for (const st of it.sep)
                if (st.type === "newline")
                  return true;
            }
            if (containsNewline(it.key) || containsNewline(it.value))
              return true;
          }
          return false;
        default:
          return true;
      }
    }
    exports2.containsNewline = containsNewline;
  }
});

// node_modules/yaml/dist/compose/util-flow-indent-check.js
var require_util_flow_indent_check = __commonJS({
  "node_modules/yaml/dist/compose/util-flow-indent-check.js"(exports2) {
    "use strict";
    var utilContainsNewline = require_util_contains_newline();
    function flowIndentCheck(indent, fc, onError) {
      if (fc?.type === "flow-collection") {
        const end = fc.end[0];
        if (end.indent === indent && (end.source === "]" || end.source === "}") && utilContainsNewline.containsNewline(fc)) {
          const msg = "Flow end indicator should be more indented than parent";
          onError(end, "BAD_INDENT", msg, true);
        }
      }
    }
    exports2.flowIndentCheck = flowIndentCheck;
  }
});

// node_modules/yaml/dist/compose/util-map-includes.js
var require_util_map_includes = __commonJS({
  "node_modules/yaml/dist/compose/util-map-includes.js"(exports2) {
    "use strict";
    var identity = require_identity();
    function mapIncludes(ctx, items, search) {
      const { uniqueKeys } = ctx.options;
      if (uniqueKeys === false)
        return false;
      const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || identity.isScalar(a) && identity.isScalar(b) && a.value === b.value;
      return items.some((pair) => isEqual(pair.key, search));
    }
    exports2.mapIncludes = mapIncludes;
  }
});

// node_modules/yaml/dist/compose/resolve-block-map.js
var require_resolve_block_map = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-map.js"(exports2) {
    "use strict";
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    var utilMapIncludes = require_util_map_includes();
    var startColMsg = "All mapping items must start at the same column";
    function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLMap.YAMLMap;
      const map = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      let offset = bm.offset;
      let commentEnd = null;
      for (const collItem of bm.items) {
        const { start, key, sep, value } = collItem;
        const keyProps = resolveProps.resolveProps(start, {
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: bm.indent,
          startOnNewline: true
        });
        const implicitKey = !keyProps.found;
        if (implicitKey) {
          if (key) {
            if (key.type === "block-seq")
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
            else if ("indent" in key && key.indent !== bm.indent)
              onError(offset, "BAD_INDENT", startColMsg);
          }
          if (!keyProps.anchor && !keyProps.tag && !sep) {
            commentEnd = keyProps.end;
            if (keyProps.comment) {
              if (map.comment)
                map.comment += "\n" + keyProps.comment;
              else
                map.comment = keyProps.comment;
            }
            continue;
          }
          if (keyProps.newlineAfterProp || utilContainsNewline.containsNewline(key)) {
            onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
          }
        } else if (keyProps.found?.indent !== bm.indent) {
          onError(offset, "BAD_INDENT", startColMsg);
        }
        ctx.atKey = true;
        const keyStart = keyProps.end;
        const keyNode = key ? composeNode(ctx, key, keyProps, onError) : composeEmptyNode(ctx, keyStart, start, null, keyProps, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bm.indent, key, onError);
        ctx.atKey = false;
        if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        const valueProps = resolveProps.resolveProps(sep ?? [], {
          indicator: "map-value-ind",
          next: value,
          offset: keyNode.range[2],
          onError,
          parentIndent: bm.indent,
          startOnNewline: !key || key.type === "block-scalar"
        });
        offset = valueProps.end;
        if (valueProps.found) {
          if (implicitKey) {
            if (value?.type === "block-map" && !valueProps.hasNewline)
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
            if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
              onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep, null, valueProps, onError);
          if (ctx.schema.compat)
            utilFlowIndentCheck.flowIndentCheck(bm.indent, value, onError);
          offset = valueNode.range[2];
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        } else {
          if (implicitKey)
            onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
          if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        }
      }
      if (commentEnd && commentEnd < offset)
        onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
      map.range = [bm.offset, offset, commentEnd ?? offset];
      return map;
    }
    exports2.resolveBlockMap = resolveBlockMap;
  }
});

// node_modules/yaml/dist/compose/resolve-block-seq.js
var require_resolve_block_seq = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-seq.js"(exports2) {
    "use strict";
    var YAMLSeq = require_YAMLSeq();
    var resolveProps = require_resolve_props();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLSeq.YAMLSeq;
      const seq = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = bs.offset;
      let commentEnd = null;
      for (const { start, value } of bs.items) {
        const props = resolveProps.resolveProps(start, {
          indicator: "seq-item-ind",
          next: value,
          offset,
          onError,
          parentIndent: bs.indent,
          startOnNewline: true
        });
        if (!props.found) {
          if (props.anchor || props.tag || value) {
            if (value?.type === "block-seq")
              onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
            else
              onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
          } else {
            commentEnd = props.end;
            if (props.comment)
              seq.comment = props.comment;
            continue;
          }
        }
        const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bs.indent, value, onError);
        offset = node.range[2];
        seq.items.push(node);
      }
      seq.range = [bs.offset, offset, commentEnd ?? offset];
      return seq;
    }
    exports2.resolveBlockSeq = resolveBlockSeq;
  }
});

// node_modules/yaml/dist/compose/resolve-end.js
var require_resolve_end = __commonJS({
  "node_modules/yaml/dist/compose/resolve-end.js"(exports2) {
    "use strict";
    function resolveEnd(end, offset, reqSpace, onError) {
      let comment = "";
      if (end) {
        let hasSpace = false;
        let sep = "";
        for (const token of end) {
          const { source, type } = token;
          switch (type) {
            case "space":
              hasSpace = true;
              break;
            case "comment": {
              if (reqSpace && !hasSpace)
                onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
              const cb = source.substring(1) || " ";
              if (!comment)
                comment = cb;
              else
                comment += sep + cb;
              sep = "";
              break;
            }
            case "newline":
              if (comment)
                sep += source;
              hasSpace = true;
              break;
            default:
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
          }
          offset += source.length;
        }
      }
      return { comment, offset };
    }
    exports2.resolveEnd = resolveEnd;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-collection.js
var require_resolve_flow_collection = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-collection.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilMapIncludes = require_util_map_includes();
    var blockMsg = "Block collections are not allowed within flow collections";
    var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
    function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
      const isMap = fc.start.source === "{";
      const fcName = isMap ? "flow map" : "flow sequence";
      const NodeClass = tag?.nodeClass ?? (isMap ? YAMLMap.YAMLMap : YAMLSeq.YAMLSeq);
      const coll = new NodeClass(ctx.schema);
      coll.flow = true;
      const atRoot = ctx.atRoot;
      if (atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = fc.offset + fc.start.source.length;
      for (let i = 0; i < fc.items.length; ++i) {
        const collItem = fc.items[i];
        const { start, key, sep, value } = collItem;
        const props = resolveProps.resolveProps(start, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep && !value) {
            if (i === 0 && props.comma)
              onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
            else if (i < fc.items.length - 1)
              onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
            if (props.comment) {
              if (coll.comment)
                coll.comment += "\n" + props.comment;
              else
                coll.comment = props.comment;
            }
            offset = props.end;
            continue;
          }
          if (!isMap && ctx.options.strict && utilContainsNewline.containsNewline(key))
            onError(
              key,
              // checked by containsNewline()
              "MULTILINE_IMPLICIT_KEY",
              "Implicit keys of flow sequence pairs need to be on a single line"
            );
        }
        if (i === 0) {
          if (props.comma)
            onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        } else {
          if (!props.comma)
            onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
          if (props.comment) {
            let prevItemComment = "";
            loop: for (const st of start) {
              switch (st.type) {
                case "comma":
                case "space":
                  break;
                case "comment":
                  prevItemComment = st.source.substring(1);
                  break loop;
                default:
                  break loop;
              }
            }
            if (prevItemComment) {
              let prev = coll.items[coll.items.length - 1];
              if (identity.isPair(prev))
                prev = prev.value ?? prev.key;
              if (prev.comment)
                prev.comment += "\n" + prevItemComment;
              else
                prev.comment = prevItemComment;
              props.comment = props.comment.substring(prevItemComment.length + 1);
            }
          }
        }
        if (!isMap && !sep && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep, null, props, onError);
          coll.items.push(valueNode);
          offset = valueNode.range[2];
          if (isBlock(value))
            onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
        } else {
          ctx.atKey = true;
          const keyStart = props.end;
          const keyNode = key ? composeNode(ctx, key, props, onError) : composeEmptyNode(ctx, keyStart, start, null, props, onError);
          if (isBlock(key))
            onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
          ctx.atKey = false;
          const valueProps = resolveProps.resolveProps(sep ?? [], {
            flow: fcName,
            indicator: "map-value-ind",
            next: value,
            offset: keyNode.range[2],
            onError,
            parentIndent: fc.indent,
            startOnNewline: false
          });
          if (valueProps.found) {
            if (!isMap && !props.found && ctx.options.strict) {
              if (sep)
                for (const st of sep) {
                  if (st === valueProps.found)
                    break;
                  if (st.type === "newline") {
                    onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                    break;
                  }
                }
              if (props.start < valueProps.found.offset - 1024)
                onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
            }
          } else if (value) {
            if ("source" in value && value.source?.[0] === ":")
              onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
            else
              onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep, null, valueProps, onError) : null;
          if (valueNode) {
            if (isBlock(value))
              onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
          } else if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          if (isMap) {
            const map = coll;
            if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
              onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
            map.items.push(pair);
          } else {
            const map = new YAMLMap.YAMLMap(ctx.schema);
            map.flow = true;
            map.items.push(pair);
            const endRange = (valueNode ?? keyNode).range;
            map.range = [keyNode.range[0], endRange[1], endRange[2]];
            coll.items.push(map);
          }
          offset = valueNode ? valueNode.range[2] : valueProps.end;
        }
      }
      const expectedEnd = isMap ? "}" : "]";
      const [ce, ...ee] = fc.end;
      let cePos = offset;
      if (ce?.source === expectedEnd)
        cePos = ce.offset + ce.source.length;
      else {
        const name = fcName[0].toUpperCase() + fcName.substring(1);
        const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
        onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
        if (ce && ce.source.length !== 1)
          ee.unshift(ce);
      }
      if (ee.length > 0) {
        const end = resolveEnd.resolveEnd(ee, cePos, ctx.options.strict, onError);
        if (end.comment) {
          if (coll.comment)
            coll.comment += "\n" + end.comment;
          else
            coll.comment = end.comment;
        }
        coll.range = [fc.offset, cePos, end.offset];
      } else {
        coll.range = [fc.offset, cePos, cePos];
      }
      return coll;
    }
    exports2.resolveFlowCollection = resolveFlowCollection;
  }
});

// node_modules/yaml/dist/compose/compose-collection.js
var require_compose_collection = __commonJS({
  "node_modules/yaml/dist/compose/compose-collection.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveBlockMap = require_resolve_block_map();
    var resolveBlockSeq = require_resolve_block_seq();
    var resolveFlowCollection = require_resolve_flow_collection();
    function resolveCollection(CN, ctx, token, onError, tagName, tag) {
      const coll = token.type === "block-map" ? resolveBlockMap.resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq.resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection.resolveFlowCollection(CN, ctx, token, onError, tag);
      const Coll = coll.constructor;
      if (tagName === "!" || tagName === Coll.tagName) {
        coll.tag = Coll.tagName;
        return coll;
      }
      if (tagName)
        coll.tag = tagName;
      return coll;
    }
    function composeCollection(CN, ctx, token, props, onError) {
      const tagToken = props.tag;
      const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
      if (token.type === "block-seq") {
        const { anchor, newlineAfterProp: nl } = props;
        const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
        if (lastProp && (!nl || nl.offset < lastProp.offset)) {
          const message = "Missing newline after block sequence props";
          onError(lastProp, "MISSING_CHAR", message);
        }
      }
      const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
      if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.YAMLSeq.tagName && expType === "seq") {
        return resolveCollection(CN, ctx, token, onError, tagName);
      }
      let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
      if (!tag) {
        const kt = ctx.schema.knownTags[tagName];
        if (kt?.collection === expType) {
          ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
          tag = kt;
        } else {
          if (kt) {
            onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
          } else {
            onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
          }
          return resolveCollection(CN, ctx, token, onError, tagName);
        }
      }
      const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
      const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
      const node = identity.isNode(res) ? res : new Scalar.Scalar(res);
      node.range = coll.range;
      node.tag = tagName;
      if (tag?.format)
        node.format = tag.format;
      return node;
    }
    exports2.composeCollection = composeCollection;
  }
});

// node_modules/yaml/dist/compose/resolve-block-scalar.js
var require_resolve_block_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-scalar.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    function resolveBlockScalar(ctx, scalar, onError) {
      const start = scalar.offset;
      const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
      if (!header)
        return { value: "", type: null, comment: "", range: [start, start, start] };
      const type = header.mode === ">" ? Scalar.Scalar.BLOCK_FOLDED : Scalar.Scalar.BLOCK_LITERAL;
      const lines = scalar.source ? splitLines(scalar.source) : [];
      let chompStart = lines.length;
      for (let i = lines.length - 1; i >= 0; --i) {
        const content = lines[i][1];
        if (content === "" || content === "\r")
          chompStart = i;
        else
          break;
      }
      if (chompStart === 0) {
        const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
        let end2 = start + header.length;
        if (scalar.source)
          end2 += scalar.source.length;
        return { value: value2, type, comment: header.comment, range: [start, end2, end2] };
      }
      let trimIndent = scalar.indent + header.indent;
      let offset = scalar.offset + header.length;
      let contentStart = 0;
      for (let i = 0; i < chompStart; ++i) {
        const [indent, content] = lines[i];
        if (content === "" || content === "\r") {
          if (header.indent === 0 && indent.length > trimIndent)
            trimIndent = indent.length;
        } else {
          if (indent.length < trimIndent) {
            const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
            onError(offset + indent.length, "MISSING_CHAR", message);
          }
          if (header.indent === 0)
            trimIndent = indent.length;
          contentStart = i;
          if (trimIndent === 0 && !ctx.atRoot) {
            const message = "Block scalar values in collections must be indented";
            onError(offset, "BAD_INDENT", message);
          }
          break;
        }
        offset += indent.length + content.length + 1;
      }
      for (let i = lines.length - 1; i >= chompStart; --i) {
        if (lines[i][0].length > trimIndent)
          chompStart = i + 1;
      }
      let value = "";
      let sep = "";
      let prevMoreIndented = false;
      for (let i = 0; i < contentStart; ++i)
        value += lines[i][0].slice(trimIndent) + "\n";
      for (let i = contentStart; i < chompStart; ++i) {
        let [indent, content] = lines[i];
        offset += indent.length + content.length + 1;
        const crlf = content[content.length - 1] === "\r";
        if (crlf)
          content = content.slice(0, -1);
        if (content && indent.length < trimIndent) {
          const src = header.indent ? "explicit indentation indicator" : "first line";
          const message = `Block scalar lines must not be less indented than their ${src}`;
          onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
          indent = "";
        }
        if (type === Scalar.Scalar.BLOCK_LITERAL) {
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep === " ")
            sep = "\n";
          else if (!prevMoreIndented && sep === "\n")
            sep = "\n\n";
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep === "\n")
            value += "\n";
          else
            sep = "\n";
        } else {
          value += sep + content;
          sep = " ";
          prevMoreIndented = false;
        }
      }
      switch (header.chomp) {
        case "-":
          break;
        case "+":
          for (let i = chompStart; i < lines.length; ++i)
            value += "\n" + lines[i][0].slice(trimIndent);
          if (value[value.length - 1] !== "\n")
            value += "\n";
          break;
        default:
          value += "\n";
      }
      const end = start + header.length + scalar.source.length;
      return { value, type, comment: header.comment, range: [start, end, end] };
    }
    function parseBlockScalarHeader({ offset, props }, strict, onError) {
      if (props[0].type !== "block-scalar-header") {
        onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
        return null;
      }
      const { source } = props[0];
      const mode = source[0];
      let indent = 0;
      let chomp = "";
      let error = -1;
      for (let i = 1; i < source.length; ++i) {
        const ch = source[i];
        if (!chomp && (ch === "-" || ch === "+"))
          chomp = ch;
        else {
          const n = Number(ch);
          if (!indent && n)
            indent = n;
          else if (error === -1)
            error = offset + i;
        }
      }
      if (error !== -1)
        onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
      let hasSpace = false;
      let comment = "";
      let length = source.length;
      for (let i = 1; i < props.length; ++i) {
        const token = props[i];
        switch (token.type) {
          case "space":
            hasSpace = true;
          // fallthrough
          case "newline":
            length += token.source.length;
            break;
          case "comment":
            if (strict && !hasSpace) {
              const message = "Comments must be separated from other tokens by white space characters";
              onError(token, "MISSING_CHAR", message);
            }
            length += token.source.length;
            comment = token.source.substring(1);
            break;
          case "error":
            onError(token, "UNEXPECTED_TOKEN", token.message);
            length += token.source.length;
            break;
          /* istanbul ignore next should not happen */
          default: {
            const message = `Unexpected token in block scalar header: ${token.type}`;
            onError(token, "UNEXPECTED_TOKEN", message);
            const ts = token.source;
            if (ts && typeof ts === "string")
              length += ts.length;
          }
        }
      }
      return { mode, indent, chomp, comment, length };
    }
    function splitLines(source) {
      const split = source.split(/\n( *)/);
      const first = split[0];
      const m = first.match(/^( *)/);
      const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
      const lines = [line0];
      for (let i = 1; i < split.length; i += 2)
        lines.push([split[i], split[i + 1]]);
      return lines;
    }
    exports2.resolveBlockScalar = resolveBlockScalar;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-scalar.js
var require_resolve_flow_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-scalar.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var resolveEnd = require_resolve_end();
    function resolveFlowScalar(scalar, strict, onError) {
      const { offset, type, source, end } = scalar;
      let _type;
      let value;
      const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
      switch (type) {
        case "scalar":
          _type = Scalar.Scalar.PLAIN;
          value = plainValue(source, _onError);
          break;
        case "single-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_SINGLE;
          value = singleQuotedValue(source, _onError);
          break;
        case "double-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_DOUBLE;
          value = doubleQuotedValue(source, _onError);
          break;
        /* istanbul ignore next should not happen */
        default:
          onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
          return {
            value: "",
            type: null,
            comment: "",
            range: [offset, offset + source.length, offset + source.length]
          };
      }
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, strict, onError);
      return {
        value,
        type: _type,
        comment: re.comment,
        range: [offset, valueEnd, re.offset]
      };
    }
    function plainValue(source, onError) {
      let badChar = "";
      switch (source[0]) {
        /* istanbul ignore next should not happen */
        case "	":
          badChar = "a tab character";
          break;
        case ",":
          badChar = "flow indicator character ,";
          break;
        case "%":
          badChar = "directive indicator character %";
          break;
        case "|":
        case ">": {
          badChar = `block scalar indicator ${source[0]}`;
          break;
        }
        case "@":
        case "`": {
          badChar = `reserved character ${source[0]}`;
          break;
        }
      }
      if (badChar)
        onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
      return unfoldLines(source);
    }
    function singleQuotedValue(source, onError) {
      if (source[source.length - 1] !== "'" || source.length === 1)
        onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
      return unfoldLines(source.slice(1, -1)).replace(/''/g, "'");
    }
    function unfoldLines(source) {
      const line = /(.*?)\r?\n/sy;
      let match = line.exec(source);
      if (!match)
        return source;
      let trimEnd, trimBoth;
      try {
        trimEnd = new RegExp("(?<![ 	])[ 	]+$");
        trimBoth = new RegExp("^[ 	]+|(?<![ 	])[ 	]+$", "g");
      } catch {
        trimEnd = /[ \t]+$/;
        trimBoth = /^[ \t]+|[ \t]+$/g;
      }
      let res = match[1].replace(trimEnd, "");
      let sep = " ";
      let pos = line.lastIndex;
      while (match = line.exec(source)) {
        const lm = match[1].replace(trimBoth, "");
        if (lm === "") {
          if (sep === "\n")
            res += sep;
          else
            sep = "\n";
        } else {
          res += sep + lm;
          sep = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep + (match?.[1] ?? "");
    }
    function doubleQuotedValue(source, onError) {
      let res = "";
      for (let i = 1; i < source.length - 1; ++i) {
        const ch = source[i];
        if (ch === "\r" && source[i + 1] === "\n")
          continue;
        if (ch === "\n") {
          const { fold, offset } = foldNewline(source, i);
          res += fold;
          i = offset;
        } else if (ch === "\\") {
          let next = source[++i];
          const cc = escapeCodes[next];
          if (cc)
            res += cc;
          else if (next === "\n") {
            next = source[i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "\r" && source[i + 1] === "\n") {
            next = source[++i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "x" || next === "u" || next === "U") {
            const length = next === "x" ? 2 : next === "u" ? 4 : 8;
            res += parseCharCode(source, i + 1, length, onError);
            i += length;
          } else {
            const raw = source.substr(i - 1, 2);
            onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i;
          let next = source[i + 1];
          while (next === " " || next === "	")
            next = source[++i + 1];
          if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
            res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
        } else {
          res += ch;
        }
      }
      if (source[source.length - 1] !== '"' || source.length === 1)
        onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
      return res;
    }
    function foldNewline(source, offset) {
      let fold = "";
      let ch = source[offset + 1];
      while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[offset + 2] !== "\n")
          break;
        if (ch === "\n")
          fold += "\n";
        offset += 1;
        ch = source[offset + 1];
      }
      if (!fold)
        fold = " ";
      return { fold, offset };
    }
    var escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "\x85",
      // Unicode next line
      _: "\xA0",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
    function parseCharCode(source, offset, length, onError) {
      const cc = source.substr(offset, length);
      const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
      const code = ok ? parseInt(cc, 16) : NaN;
      try {
        return String.fromCodePoint(code);
      } catch {
        const raw = source.substr(offset - 2, length + 2);
        onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        return raw;
      }
    }
    exports2.resolveFlowScalar = resolveFlowScalar;
  }
});

// node_modules/yaml/dist/compose/compose-scalar.js
var require_compose_scalar = __commonJS({
  "node_modules/yaml/dist/compose/compose-scalar.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    function composeScalar(ctx, token, tagToken, onError) {
      const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
      const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
      let tag;
      if (ctx.options.stringKeys && ctx.atKey) {
        tag = ctx.schema[identity.SCALAR];
      } else if (tagName)
        tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
      else if (token.type === "scalar")
        tag = findScalarTagByTest(ctx, value, token, onError);
      else
        tag = ctx.schema[identity.SCALAR];
      let scalar;
      try {
        const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
        scalar = identity.isScalar(res) ? res : new Scalar.Scalar(res);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
        scalar = new Scalar.Scalar(value);
      }
      scalar.range = range;
      scalar.source = value;
      if (type)
        scalar.type = type;
      if (tagName)
        scalar.tag = tagName;
      if (tag.format)
        scalar.format = tag.format;
      if (comment)
        scalar.comment = comment;
      return scalar;
    }
    function findScalarTagByName(schema, value, tagName, tagToken, onError) {
      if (tagName === "!")
        return schema[identity.SCALAR];
      const matchWithTest = [];
      for (const tag of schema.tags) {
        if (!tag.collection && tag.tag === tagName) {
          if (tag.default && tag.test)
            matchWithTest.push(tag);
          else
            return tag;
        }
      }
      for (const tag of matchWithTest)
        if (tag.test?.test(value))
          return tag;
      const kt = schema.knownTags[tagName];
      if (kt && !kt.collection) {
        schema.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
        return kt;
      }
      onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
      return schema[identity.SCALAR];
    }
    function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
      const tag = schema.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value)) || schema[identity.SCALAR];
      if (schema.compat) {
        const compat = schema.compat.find((tag2) => tag2.default && tag2.test?.test(value)) ?? schema[identity.SCALAR];
        if (tag.tag !== compat.tag) {
          const ts = directives.tagString(tag.tag);
          const cs = directives.tagString(compat.tag);
          const msg = `Value may be parsed as either ${ts} or ${cs}`;
          onError(token, "TAG_RESOLVE_FAILED", msg, true);
        }
      }
      return tag;
    }
    exports2.composeScalar = composeScalar;
  }
});

// node_modules/yaml/dist/compose/util-empty-scalar-position.js
var require_util_empty_scalar_position = __commonJS({
  "node_modules/yaml/dist/compose/util-empty-scalar-position.js"(exports2) {
    "use strict";
    function emptyScalarPosition(offset, before, pos) {
      if (before) {
        pos ?? (pos = before.length);
        for (let i = pos - 1; i >= 0; --i) {
          let st = before[i];
          switch (st.type) {
            case "space":
            case "comment":
            case "newline":
              offset -= st.source.length;
              continue;
          }
          st = before[++i];
          while (st?.type === "space") {
            offset += st.source.length;
            st = before[++i];
          }
          break;
        }
      }
      return offset;
    }
    exports2.emptyScalarPosition = emptyScalarPosition;
  }
});

// node_modules/yaml/dist/compose/compose-node.js
var require_compose_node = __commonJS({
  "node_modules/yaml/dist/compose/compose-node.js"(exports2) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var composeCollection = require_compose_collection();
    var composeScalar = require_compose_scalar();
    var resolveEnd = require_resolve_end();
    var utilEmptyScalarPosition = require_util_empty_scalar_position();
    var CN = { composeNode, composeEmptyNode };
    function composeNode(ctx, token, props, onError) {
      const atKey = ctx.atKey;
      const { spaceBefore, comment, anchor, tag } = props;
      let node;
      let isSrcToken = true;
      switch (token.type) {
        case "alias":
          node = composeAlias(ctx, token, onError);
          if (anchor || tag)
            onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
          break;
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "block-scalar":
          node = composeScalar.composeScalar(ctx, token, tag, onError);
          if (anchor)
            node.anchor = anchor.source.substring(1);
          break;
        case "block-map":
        case "block-seq":
        case "flow-collection":
          try {
            node = composeCollection.composeCollection(CN, ctx, token, props, onError);
            if (anchor)
              node.anchor = anchor.source.substring(1);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onError(token, "RESOURCE_EXHAUSTION", message);
          }
          break;
        default: {
          const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
          onError(token, "UNEXPECTED_TOKEN", message);
          isSrcToken = false;
        }
      }
      node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
      if (anchor && node.anchor === "")
        onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      if (atKey && ctx.options.stringKeys && (!identity.isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
        const msg = "With stringKeys, all keys must be strings";
        onError(tag ?? token, "NON_STRING_KEY", msg);
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        if (token.type === "scalar" && token.source === "")
          node.comment = comment;
        else
          node.commentBefore = comment;
      }
      if (ctx.options.keepSourceTokens && isSrcToken)
        node.srcToken = token;
      return node;
    }
    function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
      const token = {
        type: "scalar",
        offset: utilEmptyScalarPosition.emptyScalarPosition(offset, before, pos),
        indent: -1,
        source: ""
      };
      const node = composeScalar.composeScalar(ctx, token, tag, onError);
      if (anchor) {
        node.anchor = anchor.source.substring(1);
        if (node.anchor === "")
          onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        node.comment = comment;
        node.range[2] = end;
      }
      return node;
    }
    function composeAlias({ options }, { offset, source, end }, onError) {
      const alias = new Alias.Alias(source.substring(1));
      if (alias.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options.strict, onError);
      alias.range = [offset, valueEnd, re.offset];
      if (re.comment)
        alias.comment = re.comment;
      return alias;
    }
    exports2.composeEmptyNode = composeEmptyNode;
    exports2.composeNode = composeNode;
  }
});

// node_modules/yaml/dist/compose/compose-doc.js
var require_compose_doc = __commonJS({
  "node_modules/yaml/dist/compose/compose-doc.js"(exports2) {
    "use strict";
    var Document = require_Document();
    var composeNode = require_compose_node();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    function composeDoc(options, directives, { offset, start, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options);
      const doc = new Document.Document(void 0, opts);
      const ctx = {
        atKey: false,
        atRoot: true,
        directives: doc.directives,
        options: doc.options,
        schema: doc.schema
      };
      const props = resolveProps.resolveProps(start, {
        indicator: "doc-start",
        next: value ?? end?.[0],
        offset,
        onError,
        parentIndent: 0,
        startOnNewline: true
      });
      if (props.found) {
        doc.directives.docStart = true;
        if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
          onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
      }
      doc.contents = value ? composeNode.composeNode(ctx, value, props, onError) : composeNode.composeEmptyNode(ctx, props.end, start, null, props, onError);
      const contentEnd = doc.contents.range[2];
      const re = resolveEnd.resolveEnd(end, contentEnd, false, onError);
      if (re.comment)
        doc.comment = re.comment;
      doc.range = [offset, contentEnd, re.offset];
      return doc;
    }
    exports2.composeDoc = composeDoc;
  }
});

// node_modules/yaml/dist/compose/composer.js
var require_composer = __commonJS({
  "node_modules/yaml/dist/compose/composer.js"(exports2) {
    "use strict";
    var node_process = require("process");
    var directives = require_directives();
    var Document = require_Document();
    var errors = require_errors();
    var identity = require_identity();
    var composeDoc = require_compose_doc();
    var resolveEnd = require_resolve_end();
    function getErrorPos(src) {
      if (typeof src === "number")
        return [src, src + 1];
      if (Array.isArray(src))
        return src.length === 2 ? src : [src[0], src[1]];
      const { offset, source } = src;
      return [offset, offset + (typeof source === "string" ? source.length : 1)];
    }
    function parsePrelude(prelude) {
      let comment = "";
      let atComment = false;
      let afterEmptyLine = false;
      for (let i = 0; i < prelude.length; ++i) {
        const source = prelude[i];
        switch (source[0]) {
          case "#":
            comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
            atComment = true;
            afterEmptyLine = false;
            break;
          case "%":
            if (prelude[i + 1]?.[0] !== "#")
              i += 1;
            atComment = false;
            break;
          default:
            if (!atComment)
              afterEmptyLine = true;
            atComment = false;
        }
      }
      return { comment, afterEmptyLine };
    }
    var Composer = class {
      constructor(options = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new errors.YAMLWarning(pos, code, message));
          else
            this.errors.push(new errors.YAMLParseError(pos, code, message));
        };
        this.directives = new directives.Directives({ version: options.version || "1.2" });
        this.options = options;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (identity.isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (identity.isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          for (let i = 0; i < this.errors.length; ++i)
            doc.errors.push(this.errors[i]);
          for (let i = 0; i < this.warnings.length; ++i)
            doc.warnings.push(this.warnings[i]);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        if (node_process.env.LOG_STREAM)
          console.dir(token, { depth: null });
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc.composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd.resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document.Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
    exports2.Composer = Composer;
  }
});

// node_modules/yaml/dist/parse/cst-scalar.js
var require_cst_scalar = __commonJS({
  "node_modules/yaml/dist/parse/cst-scalar.js"(exports2) {
    "use strict";
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    var errors = require_errors();
    var stringifyString = require_stringifyString();
    function resolveAsScalar(token, strict = true, onError) {
      if (token) {
        const _onError = (pos, code, message) => {
          const offset = typeof pos === "number" ? pos : Array.isArray(pos) ? pos[0] : pos.offset;
          if (onError)
            onError(offset, code, message);
          else
            throw new errors.YAMLParseError([offset, offset + 1], code, message);
        };
        switch (token.type) {
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return resolveFlowScalar.resolveFlowScalar(token, strict, _onError);
          case "block-scalar":
            return resolveBlockScalar.resolveBlockScalar({ options: { strict } }, token, _onError);
        }
      }
      return null;
    }
    function createScalarToken(value, context) {
      const { implicitKey = false, indent, inFlow = false, offset = -1, type = "PLAIN" } = context;
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey,
        indent: indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      const end = context.end ?? [
        { type: "newline", offset: -1, indent, source: "\n" }
      ];
      switch (source[0]) {
        case "|":
        case ">": {
          const he = source.indexOf("\n");
          const head = source.substring(0, he);
          const body = source.substring(he + 1) + "\n";
          const props = [
            { type: "block-scalar-header", offset, indent, source: head }
          ];
          if (!addEndtoBlockProps(props, end))
            props.push({ type: "newline", offset: -1, indent, source: "\n" });
          return { type: "block-scalar", offset, indent, props, source: body };
        }
        case '"':
          return { type: "double-quoted-scalar", offset, indent, source, end };
        case "'":
          return { type: "single-quoted-scalar", offset, indent, source, end };
        default:
          return { type: "scalar", offset, indent, source, end };
      }
    }
    function setScalarValue(token, value, context = {}) {
      let { afterKey = false, implicitKey = false, inFlow = false, type } = context;
      let indent = "indent" in token ? token.indent : null;
      if (afterKey && typeof indent === "number")
        indent += 2;
      if (!type)
        switch (token.type) {
          case "single-quoted-scalar":
            type = "QUOTE_SINGLE";
            break;
          case "double-quoted-scalar":
            type = "QUOTE_DOUBLE";
            break;
          case "block-scalar": {
            const header = token.props[0];
            if (header.type !== "block-scalar-header")
              throw new Error("Invalid block scalar header");
            type = header.source[0] === ">" ? "BLOCK_FOLDED" : "BLOCK_LITERAL";
            break;
          }
          default:
            type = "PLAIN";
        }
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey: implicitKey || indent === null,
        indent: indent !== null && indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      switch (source[0]) {
        case "|":
        case ">":
          setBlockScalarValue(token, source);
          break;
        case '"':
          setFlowScalarValue(token, source, "double-quoted-scalar");
          break;
        case "'":
          setFlowScalarValue(token, source, "single-quoted-scalar");
          break;
        default:
          setFlowScalarValue(token, source, "scalar");
      }
    }
    function setBlockScalarValue(token, source) {
      const he = source.indexOf("\n");
      const head = source.substring(0, he);
      const body = source.substring(he + 1) + "\n";
      if (token.type === "block-scalar") {
        const header = token.props[0];
        if (header.type !== "block-scalar-header")
          throw new Error("Invalid block scalar header");
        header.source = head;
        token.source = body;
      } else {
        const { offset } = token;
        const indent = "indent" in token ? token.indent : -1;
        const props = [
          { type: "block-scalar-header", offset, indent, source: head }
        ];
        if (!addEndtoBlockProps(props, "end" in token ? token.end : void 0))
          props.push({ type: "newline", offset: -1, indent, source: "\n" });
        for (const key of Object.keys(token))
          if (key !== "type" && key !== "offset")
            delete token[key];
        Object.assign(token, { type: "block-scalar", indent, props, source: body });
      }
    }
    function addEndtoBlockProps(props, end) {
      if (end)
        for (const st of end)
          switch (st.type) {
            case "space":
            case "comment":
              props.push(st);
              break;
            case "newline":
              props.push(st);
              return true;
          }
      return false;
    }
    function setFlowScalarValue(token, source, type) {
      switch (token.type) {
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          token.type = type;
          token.source = source;
          break;
        case "block-scalar": {
          const end = token.props.slice(1);
          let oa = source.length;
          if (token.props[0].type === "block-scalar-header")
            oa -= token.props[0].source.length;
          for (const tok of end)
            tok.offset += oa;
          delete token.props;
          Object.assign(token, { type, source, end });
          break;
        }
        case "block-map":
        case "block-seq": {
          const offset = token.offset + source.length;
          const nl = { type: "newline", offset, indent: token.indent, source: "\n" };
          delete token.items;
          Object.assign(token, { type, source, end: [nl] });
          break;
        }
        default: {
          const indent = "indent" in token ? token.indent : -1;
          const end = "end" in token && Array.isArray(token.end) ? token.end.filter((st) => st.type === "space" || st.type === "comment" || st.type === "newline") : [];
          for (const key of Object.keys(token))
            if (key !== "type" && key !== "offset")
              delete token[key];
          Object.assign(token, { type, indent, source, end });
        }
      }
    }
    exports2.createScalarToken = createScalarToken;
    exports2.resolveAsScalar = resolveAsScalar;
    exports2.setScalarValue = setScalarValue;
  }
});

// node_modules/yaml/dist/parse/cst-stringify.js
var require_cst_stringify = __commonJS({
  "node_modules/yaml/dist/parse/cst-stringify.js"(exports2) {
    "use strict";
    var stringify = (cst) => "type" in cst ? stringifyToken(cst) : stringifyItem(cst);
    function stringifyToken(token) {
      switch (token.type) {
        case "block-scalar": {
          let res = "";
          for (const tok of token.props)
            res += stringifyToken(tok);
          return res + token.source;
        }
        case "block-map":
        case "block-seq": {
          let res = "";
          for (const item of token.items)
            res += stringifyItem(item);
          return res;
        }
        case "flow-collection": {
          let res = token.start.source;
          for (const item of token.items)
            res += stringifyItem(item);
          for (const st of token.end)
            res += st.source;
          return res;
        }
        case "document": {
          let res = stringifyItem(token);
          if (token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
        default: {
          let res = token.source;
          if ("end" in token && token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
      }
    }
    function stringifyItem({ start, key, sep, value }) {
      let res = "";
      for (const st of start)
        res += st.source;
      if (key)
        res += stringifyToken(key);
      if (sep)
        for (const st of sep)
          res += st.source;
      if (value)
        res += stringifyToken(value);
      return res;
    }
    exports2.stringify = stringify;
  }
});

// node_modules/yaml/dist/parse/cst-visit.js
var require_cst_visit = __commonJS({
  "node_modules/yaml/dist/parse/cst-visit.js"(exports2) {
    "use strict";
    var BREAK = Symbol("break visit");
    var SKIP = Symbol("skip children");
    var REMOVE = Symbol("remove item");
    function visit(cst, visitor) {
      if ("type" in cst && cst.type === "document")
        cst = { start: cst.start, value: cst.value };
      _visit(Object.freeze([]), cst, visitor);
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    visit.itemAtPath = (cst, path) => {
      let item = cst;
      for (const [field, index] of path) {
        const tok = item?.[field];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit.parentCollection = (cst, path) => {
      const parent = visit.itemAtPath(cst, path.slice(0, -1));
      const field = path[path.length - 1][0];
      const coll = parent?.[field];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path, item, visitor) {
      let ctrl = visitor(item, path);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field of ["key", "value"]) {
        const token = item[field];
        if (token && "items" in token) {
          for (let i = 0; i < token.items.length; ++i) {
            const ci = _visit(Object.freeze(path.concat([[field, i]])), token.items[i], visitor);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              token.items.splice(i, 1);
              i -= 1;
            }
          }
          if (typeof ctrl === "function" && field === "key")
            ctrl = ctrl(item, path);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path) : ctrl;
    }
    exports2.visit = visit;
  }
});

// node_modules/yaml/dist/parse/cst.js
var require_cst = __commonJS({
  "node_modules/yaml/dist/parse/cst.js"(exports2) {
    "use strict";
    var cstScalar = require_cst_scalar();
    var cstStringify = require_cst_stringify();
    var cstVisit = require_cst_visit();
    var BOM = "\uFEFF";
    var DOCUMENT = "";
    var FLOW_END = "";
    var SCALAR = "";
    var isCollection = (token) => !!token && "items" in token;
    var isScalar = (token) => !!token && (token.type === "scalar" || token.type === "single-quoted-scalar" || token.type === "double-quoted-scalar" || token.type === "block-scalar");
    function prettyToken(token) {
      switch (token) {
        case BOM:
          return "<BOM>";
        case DOCUMENT:
          return "<DOC>";
        case FLOW_END:
          return "<FLOW_END>";
        case SCALAR:
          return "<SCALAR>";
        default:
          return JSON.stringify(token);
      }
    }
    function tokenType(source) {
      switch (source) {
        case BOM:
          return "byte-order-mark";
        case DOCUMENT:
          return "doc-mode";
        case FLOW_END:
          return "flow-error-end";
        case SCALAR:
          return "scalar";
        case "---":
          return "doc-start";
        case "...":
          return "doc-end";
        case "":
        case "\n":
        case "\r\n":
          return "newline";
        case "-":
          return "seq-item-ind";
        case "?":
          return "explicit-key-ind";
        case ":":
          return "map-value-ind";
        case "{":
          return "flow-map-start";
        case "}":
          return "flow-map-end";
        case "[":
          return "flow-seq-start";
        case "]":
          return "flow-seq-end";
        case ",":
          return "comma";
      }
      switch (source[0]) {
        case " ":
        case "	":
          return "space";
        case "#":
          return "comment";
        case "%":
          return "directive-line";
        case "*":
          return "alias";
        case "&":
          return "anchor";
        case "!":
          return "tag";
        case "'":
          return "single-quoted-scalar";
        case '"':
          return "double-quoted-scalar";
        case "|":
        case ">":
          return "block-scalar-header";
      }
      return null;
    }
    exports2.createScalarToken = cstScalar.createScalarToken;
    exports2.resolveAsScalar = cstScalar.resolveAsScalar;
    exports2.setScalarValue = cstScalar.setScalarValue;
    exports2.stringify = cstStringify.stringify;
    exports2.visit = cstVisit.visit;
    exports2.BOM = BOM;
    exports2.DOCUMENT = DOCUMENT;
    exports2.FLOW_END = FLOW_END;
    exports2.SCALAR = SCALAR;
    exports2.isCollection = isCollection;
    exports2.isScalar = isScalar;
    exports2.prettyToken = prettyToken;
    exports2.tokenType = tokenType;
  }
});

// node_modules/yaml/dist/parse/lexer.js
var require_lexer = __commonJS({
  "node_modules/yaml/dist/parse/lexer.js"(exports2) {
    "use strict";
    var cst = require_cst();
    function isEmpty(ch) {
      switch (ch) {
        case void 0:
        case " ":
        case "\n":
        case "\r":
        case "	":
          return true;
        default:
          return false;
      }
    }
    var hexDigits = new Set("0123456789ABCDEFabcdef");
    var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    var flowIndicatorChars = new Set(",[]{}");
    var invalidAnchorChars = new Set(" ,[]{}\n\r	");
    var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    var Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i = this.pos;
        let ch = this.buffer[i];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i + 1] === "\n";
        return false;
      }
      charAt(n) {
        return this.buffer[this.pos + n];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n) {
        return this.pos + n <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n) {
        return this.buffer.substr(this.pos, n);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === cst.BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield cst.DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s = this.peek(3);
          if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n;
          return "block-start";
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n = yield* this.pushIndicators();
        switch (line[n]) {
          case "#":
            yield* this.pushCount(line.length - n);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n += yield* this.parseBlockScalarHeader();
            n += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield cst.FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n = 0;
        while (line[n] === ",") {
          n += yield* this.pushCount(1);
          n += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n += yield* this.pushIndicators();
        switch (line[n]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote = this.charAt(0);
        let end = this.buffer.indexOf(quote, this.pos + 1);
        if (quote === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n = 0;
            while (this.buffer[end - 1 - n] === "\\")
              n += 1;
            if (n % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i = this.pos;
        while (true) {
          const ch = this.buffer[++i];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i2;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i2 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i = nl + 1;
        ch = this.buffer[i];
        while (ch === " ")
          ch = this.buffer[++i];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i];
          nl = i - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i2 = nl - 1;
            let ch2 = this.buffer[i2];
            if (ch2 === "\r")
              ch2 = this.buffer[--i2];
            const lastChar = i2;
            while (ch2 === " ")
              ch2 = this.buffer[--i2];
            if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
              nl = i2;
            else
              break;
          } while (true);
        }
        yield cst.SCALAR;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i]) {
          if (ch === ":") {
            const next = this.buffer[i + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i += 1;
                ch = "\n";
                next = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i + 1);
              if (cs === -1)
                break;
              i = Math.max(i, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield cst.SCALAR;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n) {
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos += n;
          return n;
        }
        return 0;
      }
      *pushToIndex(i, allowEmpty) {
        const s = this.buffer.slice(this.pos, i);
        if (s) {
          yield s;
          this.pos += s.length;
          return s.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        let n = 0;
        loop: while (true) {
          switch (this.charAt(0)) {
            case "!":
              n += yield* this.pushTag();
              n += yield* this.pushSpaces(true);
              continue loop;
            case "&":
              n += yield* this.pushUntil(isNotAnchorChar);
              n += yield* this.pushSpaces(true);
              continue loop;
            case "-":
            // this is an error
            case "?":
            // this is an error outside flow collections
            case ":": {
              const inFlow = this.flowLevel > 0;
              const ch1 = this.charAt(1);
              if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
                if (!inFlow)
                  this.indentNext = this.indentValue + 1;
                else if (this.flowKey)
                  this.flowKey = false;
                n += yield* this.pushCount(1);
                n += yield* this.pushSpaces(true);
                continue loop;
              }
            }
          }
          break loop;
        }
        return n;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i = this.pos + 2;
          let ch = this.buffer[i];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i];
          return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
        } else {
          let i = this.pos + 1;
          let ch = this.buffer[i];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i];
            else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
              ch = this.buffer[i += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i];
        } while (ch === " " || allowTabs && ch === "	");
        const n = i - this.pos;
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos = i;
        }
        return n;
      }
      *pushUntil(test) {
        let i = this.pos;
        let ch = this.buffer[i];
        while (!test(ch))
          ch = this.buffer[++i];
        return yield* this.pushToIndex(i, false);
      }
    };
    exports2.Lexer = Lexer;
  }
});

// node_modules/yaml/dist/parse/line-counter.js
var require_line_counter = __commonJS({
  "node_modules/yaml/dist/parse/line-counter.js"(exports2) {
    "use strict";
    var LineCounter = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start = this.lineStarts[low - 1];
          return { line: low, col: offset - start + 1 };
        };
      }
    };
    exports2.LineCounter = LineCounter;
  }
});

// node_modules/yaml/dist/parse/parser.js
var require_parser = __commonJS({
  "node_modules/yaml/dist/parse/parser.js"(exports2) {
    "use strict";
    var node_process = require("process");
    var cst = require_cst();
    var lexer = require_lexer();
    function includesToken(list, type) {
      for (let i = 0; i < list.length; ++i)
        if (list[i].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list) {
      for (let i = 0; i < list.length; ++i) {
        switch (list[i].type) {
          case "space":
          case "comment":
          case "newline":
            break;
          default:
            return i;
        }
      }
      return -1;
    }
    function isFlowToken(token) {
      switch (token?.type) {
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "flow-collection":
          return true;
        default:
          return false;
      }
    }
    function getPrevProps(parent) {
      switch (parent.type) {
        case "document":
          return parent.start;
        case "block-map": {
          const it = parent.items[parent.items.length - 1];
          return it.sep ?? it.start;
        }
        case "block-seq":
          return parent.items[parent.items.length - 1].start;
        /* istanbul ignore next should not happen */
        default:
          return [];
      }
    }
    function getFirstKeyStartProps(prev) {
      if (prev.length === 0)
        return [];
      let i = prev.length;
      loop: while (--i >= 0) {
        switch (prev[i].type) {
          case "doc-start":
          case "explicit-key-ind":
          case "map-value-ind":
          case "seq-item-ind":
          case "newline":
            break loop;
        }
      }
      while (prev[++i]?.type === "space") {
      }
      return prev.splice(i, prev.length);
    }
    function arrayPushArray(target, source) {
      if (source.length < 1e5)
        Array.prototype.push.apply(target, source);
      else
        for (let i = 0; i < source.length; ++i)
          target.push(source[i]);
    }
    function fixFlowSeqItems(fc) {
      if (fc.start.type === "flow-seq-start") {
        for (const it of fc.items) {
          if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
            if (it.key)
              it.value = it.key;
            delete it.key;
            if (isFlowToken(it.value)) {
              if (it.value.end)
                arrayPushArray(it.value.end, it.sep);
              else
                it.value.end = it.sep;
            } else
              arrayPushArray(it.start, it.sep);
            delete it.sep;
          }
        }
      }
    }
    var Parser = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new lexer.Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (node_process.env.LOG_TOKENS)
          console.log("|", cst.prettyToken(source));
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = cst.tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n) {
        return this.stack[this.stack.length - n];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start = getFirstKeyStartProps(prev);
          let sep;
          if (scalar.end) {
            sep = scalar.end;
            sep.push(this.sourceToken);
            delete scalar.end;
          } else
            sep = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start, key: scalar, sep }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map;
        } else
          yield* this.lineEnd(scalar);
      }
      *blockScalar(scalar) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map) {
        const it = map.items[map.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map.indent)) {
                const prev = map.items[map.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  map.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i = 0; i < it.sep.length; ++i) {
              const st = it.sep[i];
              switch (st.type) {
                case "newline":
                  nl.push(i);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start2 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start2 = getFirstKeyStartProps(it.start);
                  const key = it.key;
                  const sep = it.sep;
                  sep.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key, sep }]
                  });
                } else if (start.length > 0) {
                  it.sep = it.sep.concat(start, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map.items.push({ start, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start, key: fs, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs);
              } else {
                Object.assign(it, { key: fs, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map.items.push({ start });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq) {
        const it = seq.items[seq.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq.indent)) {
                const prev = seq.items[seq.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  seq.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq.indent) {
          const bv = this.startBlockValue(seq);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs, sep: [] });
              else if (it.sep)
                this.stack.push(fs);
              else
                Object.assign(it, { key: fs, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep = fc.end.splice(1, fc.end.length);
            sep.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start, key: fc, sep }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            start.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
    exports2.Parser = Parser;
  }
});

// node_modules/yaml/dist/public-api.js
var require_public_api = __commonJS({
  "node_modules/yaml/dist/public-api.js"(exports2) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var errors = require_errors();
    var log = require_log();
    var identity = require_identity();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    function parseOptions(options) {
      const prettyErrors = options.prettyErrors !== false;
      const lineCounter$1 = options.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      const docs = Array.from(composer$1.compose(parser$1.parse(source)));
      if (prettyErrors && lineCounter2)
        for (const doc of docs) {
          doc.errors.forEach(errors.prettifyError(source, lineCounter2));
          doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
        }
      if (docs.length > 0)
        return docs;
      return Object.assign([], { empty: true }, composer$1.streamInfo());
    }
    function parseDocument(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      let doc = null;
      for (const _doc of composer$1.compose(parser$1.parse(source), true, source.length)) {
        if (!doc)
          doc = _doc;
        else if (doc.options.logLevel !== "silent") {
          doc.errors.push(new errors.YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
          break;
        }
      }
      if (prettyErrors && lineCounter2) {
        doc.errors.forEach(errors.prettifyError(source, lineCounter2));
        doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
      }
      return doc;
    }
    function parse(src, reviver, options) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options === void 0 && reviver && typeof reviver === "object") {
        options = reviver;
      }
      const doc = parseDocument(src, options);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options));
    }
    function stringify(value, replacer, options) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options === void 0 && replacer) {
        options = replacer;
      }
      if (typeof options === "string")
        options = options.length;
      if (typeof options === "number") {
        const indent = Math.round(options);
        options = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity.isDocument(value) && !_replacer)
        return value.toString(options);
      return new Document.Document(value, _replacer, options).toString(options);
    }
    exports2.parse = parse;
    exports2.parseAllDocuments = parseAllDocuments;
    exports2.parseDocument = parseDocument;
    exports2.stringify = stringify;
  }
});

// node_modules/yaml/dist/index.js
var require_dist = __commonJS({
  "node_modules/yaml/dist/index.js"(exports2) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var Schema = require_Schema();
    var errors = require_errors();
    var Alias = require_Alias();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var cst = require_cst();
    var lexer = require_lexer();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    var publicApi = require_public_api();
    var visit = require_visit();
    exports2.Composer = composer.Composer;
    exports2.Document = Document.Document;
    exports2.Schema = Schema.Schema;
    exports2.YAMLError = errors.YAMLError;
    exports2.YAMLParseError = errors.YAMLParseError;
    exports2.YAMLWarning = errors.YAMLWarning;
    exports2.Alias = Alias.Alias;
    exports2.isAlias = identity.isAlias;
    exports2.isCollection = identity.isCollection;
    exports2.isDocument = identity.isDocument;
    exports2.isMap = identity.isMap;
    exports2.isNode = identity.isNode;
    exports2.isPair = identity.isPair;
    exports2.isScalar = identity.isScalar;
    exports2.isSeq = identity.isSeq;
    exports2.Pair = Pair.Pair;
    exports2.Scalar = Scalar.Scalar;
    exports2.YAMLMap = YAMLMap.YAMLMap;
    exports2.YAMLSeq = YAMLSeq.YAMLSeq;
    exports2.CST = cst;
    exports2.Lexer = lexer.Lexer;
    exports2.LineCounter = lineCounter.LineCounter;
    exports2.Parser = parser.Parser;
    exports2.parse = publicApi.parse;
    exports2.parseAllDocuments = publicApi.parseAllDocuments;
    exports2.parseDocument = publicApi.parseDocument;
    exports2.stringify = publicApi.stringify;
    exports2.visit = visit.visit;
    exports2.visitAsync = visit.visitAsync;
  }
});

// node_modules/diff/libcjs/diff/base.js
var require_base = __commonJS({
  "node_modules/diff/libcjs/diff/base.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    var Diff = (
      /** @class */
      (function() {
        function Diff2() {
        }
        Diff2.prototype.diff = function(oldStr, newStr, options) {
          if (options === void 0) {
            options = {};
          }
          var callback;
          if (typeof options === "function") {
            callback = options;
            options = {};
          } else if ("callback" in options) {
            callback = options.callback;
          }
          var oldString = this.castInput(oldStr, options);
          var newString = this.castInput(newStr, options);
          var oldTokens = this.removeEmpty(this.tokenize(oldString, options));
          var newTokens = this.removeEmpty(this.tokenize(newString, options));
          return this.diffWithOptionsObj(oldTokens, newTokens, options, callback);
        };
        Diff2.prototype.diffWithOptionsObj = function(oldTokens, newTokens, options, callback) {
          var _this = this;
          var _a;
          var done = function(value) {
            value = _this.postProcess(value, options);
            if (callback) {
              setTimeout(function() {
                callback(value);
              }, 0);
              return void 0;
            } else {
              return value;
            }
          };
          var newLen = newTokens.length, oldLen = oldTokens.length;
          var editLength = 1;
          var maxEditLength = newLen + oldLen;
          if (options.maxEditLength != null) {
            maxEditLength = Math.min(maxEditLength, options.maxEditLength);
          }
          var maxExecutionTime = (_a = options.timeout) !== null && _a !== void 0 ? _a : Infinity;
          var abortAfterTimestamp = Date.now() + maxExecutionTime;
          var bestPath = [{ oldPos: -1, lastComponent: void 0 }];
          var newPos = this.extractCommon(bestPath[0], newTokens, oldTokens, 0, options);
          if (bestPath[0].oldPos + 1 >= oldLen && newPos + 1 >= newLen) {
            return done(this.buildValues(bestPath[0].lastComponent, newTokens, oldTokens));
          }
          var minDiagonalToConsider = -Infinity, maxDiagonalToConsider = Infinity;
          var execEditLength = function() {
            for (var diagonalPath = Math.max(minDiagonalToConsider, -editLength); diagonalPath <= Math.min(maxDiagonalToConsider, editLength); diagonalPath += 2) {
              var basePath = void 0;
              var removePath = bestPath[diagonalPath - 1], addPath = bestPath[diagonalPath + 1];
              if (removePath) {
                bestPath[diagonalPath - 1] = void 0;
              }
              var canAdd = false;
              if (addPath) {
                var addPathNewPos = addPath.oldPos - diagonalPath;
                canAdd = addPath && 0 <= addPathNewPos && addPathNewPos < newLen;
              }
              var canRemove = removePath && removePath.oldPos + 1 < oldLen;
              if (!canAdd && !canRemove) {
                bestPath[diagonalPath] = void 0;
                continue;
              }
              if (!canRemove || canAdd && removePath.oldPos < addPath.oldPos) {
                basePath = _this.addToPath(addPath, true, false, 0, options);
              } else {
                basePath = _this.addToPath(removePath, false, true, 1, options);
              }
              newPos = _this.extractCommon(basePath, newTokens, oldTokens, diagonalPath, options);
              if (basePath.oldPos + 1 >= oldLen && newPos + 1 >= newLen) {
                return done(_this.buildValues(basePath.lastComponent, newTokens, oldTokens)) || true;
              } else {
                bestPath[diagonalPath] = basePath;
                if (basePath.oldPos + 1 >= oldLen) {
                  maxDiagonalToConsider = Math.min(maxDiagonalToConsider, diagonalPath - 1);
                }
                if (newPos + 1 >= newLen) {
                  minDiagonalToConsider = Math.max(minDiagonalToConsider, diagonalPath + 1);
                }
              }
            }
            editLength++;
          };
          if (callback) {
            (function exec() {
              setTimeout(function() {
                if (editLength > maxEditLength || Date.now() > abortAfterTimestamp) {
                  return callback(void 0);
                }
                if (!execEditLength()) {
                  exec();
                }
              }, 0);
            })();
          } else {
            while (editLength <= maxEditLength && Date.now() <= abortAfterTimestamp) {
              var ret = execEditLength();
              if (ret) {
                return ret;
              }
            }
          }
        };
        Diff2.prototype.addToPath = function(path, added, removed, oldPosInc, options) {
          var last = path.lastComponent;
          if (last && !options.oneChangePerToken && last.added === added && last.removed === removed) {
            return {
              oldPos: path.oldPos + oldPosInc,
              lastComponent: { count: last.count + 1, added, removed, previousComponent: last.previousComponent }
            };
          } else {
            return {
              oldPos: path.oldPos + oldPosInc,
              lastComponent: { count: 1, added, removed, previousComponent: last }
            };
          }
        };
        Diff2.prototype.extractCommon = function(basePath, newTokens, oldTokens, diagonalPath, options) {
          var newLen = newTokens.length, oldLen = oldTokens.length;
          var oldPos = basePath.oldPos, newPos = oldPos - diagonalPath, commonCount = 0;
          while (newPos + 1 < newLen && oldPos + 1 < oldLen && this.equals(oldTokens[oldPos + 1], newTokens[newPos + 1], options)) {
            newPos++;
            oldPos++;
            commonCount++;
            if (options.oneChangePerToken) {
              basePath.lastComponent = { count: 1, previousComponent: basePath.lastComponent, added: false, removed: false };
            }
          }
          if (commonCount && !options.oneChangePerToken) {
            basePath.lastComponent = { count: commonCount, previousComponent: basePath.lastComponent, added: false, removed: false };
          }
          basePath.oldPos = oldPos;
          return newPos;
        };
        Diff2.prototype.equals = function(left, right, options) {
          if (options.comparator) {
            return options.comparator(left, right);
          } else {
            return left === right || !!options.ignoreCase && left.toLowerCase() === right.toLowerCase();
          }
        };
        Diff2.prototype.removeEmpty = function(array) {
          var ret = [];
          for (var i = 0; i < array.length; i++) {
            if (array[i]) {
              ret.push(array[i]);
            }
          }
          return ret;
        };
        Diff2.prototype.castInput = function(value, options) {
          return value;
        };
        Diff2.prototype.tokenize = function(value, options) {
          return Array.from(value);
        };
        Diff2.prototype.join = function(chars) {
          return chars.join("");
        };
        Diff2.prototype.postProcess = function(changeObjects, options) {
          return changeObjects;
        };
        Object.defineProperty(Diff2.prototype, "useLongestToken", {
          get: function() {
            return false;
          },
          enumerable: false,
          configurable: true
        });
        Diff2.prototype.buildValues = function(lastComponent, newTokens, oldTokens) {
          var components = [];
          var nextComponent;
          while (lastComponent) {
            components.push(lastComponent);
            nextComponent = lastComponent.previousComponent;
            delete lastComponent.previousComponent;
            lastComponent = nextComponent;
          }
          components.reverse();
          var componentLen = components.length;
          var componentPos = 0, newPos = 0, oldPos = 0;
          for (; componentPos < componentLen; componentPos++) {
            var component = components[componentPos];
            if (!component.removed) {
              if (!component.added && this.useLongestToken) {
                var value = newTokens.slice(newPos, newPos + component.count);
                value = value.map(function(value2, i) {
                  var oldValue = oldTokens[oldPos + i];
                  return oldValue.length > value2.length ? oldValue : value2;
                });
                component.value = this.join(value);
              } else {
                component.value = this.join(newTokens.slice(newPos, newPos + component.count));
              }
              newPos += component.count;
              if (!component.added) {
                oldPos += component.count;
              }
            } else {
              component.value = this.join(oldTokens.slice(oldPos, oldPos + component.count));
              oldPos += component.count;
            }
          }
          return components;
        };
        return Diff2;
      })()
    );
    exports2.default = Diff;
  }
});

// node_modules/diff/libcjs/diff/character.js
var require_character = __commonJS({
  "node_modules/diff/libcjs/diff/character.js"(exports2) {
    "use strict";
    var __extends = exports2 && exports2.__extends || /* @__PURE__ */ (function() {
      var extendStatics = function(d, b) {
        extendStatics = Object.setPrototypeOf || { __proto__: [] } instanceof Array && function(d2, b2) {
          d2.__proto__ = b2;
        } || function(d2, b2) {
          for (var p in b2) if (Object.prototype.hasOwnProperty.call(b2, p)) d2[p] = b2[p];
        };
        return extendStatics(d, b);
      };
      return function(d, b) {
        if (typeof b !== "function" && b !== null)
          throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() {
          this.constructor = d;
        }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
      };
    })();
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.characterDiff = void 0;
    exports2.diffChars = diffChars;
    var base_js_1 = require_base();
    var CharacterDiff = (
      /** @class */
      (function(_super) {
        __extends(CharacterDiff2, _super);
        function CharacterDiff2() {
          return _super !== null && _super.apply(this, arguments) || this;
        }
        return CharacterDiff2;
      })(base_js_1.default)
    );
    exports2.characterDiff = new CharacterDiff();
    function diffChars(oldStr, newStr, options) {
      return exports2.characterDiff.diff(oldStr, newStr, options);
    }
  }
});

// node_modules/diff/libcjs/util/string.js
var require_string2 = __commonJS({
  "node_modules/diff/libcjs/util/string.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.longestCommonPrefix = longestCommonPrefix;
    exports2.longestCommonSuffix = longestCommonSuffix;
    exports2.replacePrefix = replacePrefix;
    exports2.replaceSuffix = replaceSuffix;
    exports2.removePrefix = removePrefix;
    exports2.removeSuffix = removeSuffix;
    exports2.maximumOverlap = maximumOverlap;
    exports2.hasOnlyWinLineEndings = hasOnlyWinLineEndings;
    exports2.hasOnlyUnixLineEndings = hasOnlyUnixLineEndings;
    exports2.trailingWs = trailingWs;
    exports2.leadingWs = leadingWs;
    function longestCommonPrefix(str1, str2) {
      var i;
      for (i = 0; i < str1.length && i < str2.length; i++) {
        if (str1[i] != str2[i]) {
          return str1.slice(0, i);
        }
      }
      return str1.slice(0, i);
    }
    function longestCommonSuffix(str1, str2) {
      var i;
      if (!str1 || !str2 || str1[str1.length - 1] != str2[str2.length - 1]) {
        return "";
      }
      for (i = 0; i < str1.length && i < str2.length; i++) {
        if (str1[str1.length - (i + 1)] != str2[str2.length - (i + 1)]) {
          return str1.slice(-i);
        }
      }
      return str1.slice(-i);
    }
    function replacePrefix(string, oldPrefix, newPrefix) {
      if (string.slice(0, oldPrefix.length) != oldPrefix) {
        throw Error("string ".concat(JSON.stringify(string), " doesn't start with prefix ").concat(JSON.stringify(oldPrefix), "; this is a bug"));
      }
      return newPrefix + string.slice(oldPrefix.length);
    }
    function replaceSuffix(string, oldSuffix, newSuffix) {
      if (!oldSuffix) {
        return string + newSuffix;
      }
      if (string.slice(-oldSuffix.length) != oldSuffix) {
        throw Error("string ".concat(JSON.stringify(string), " doesn't end with suffix ").concat(JSON.stringify(oldSuffix), "; this is a bug"));
      }
      return string.slice(0, -oldSuffix.length) + newSuffix;
    }
    function removePrefix(string, oldPrefix) {
      return replacePrefix(string, oldPrefix, "");
    }
    function removeSuffix(string, oldSuffix) {
      return replaceSuffix(string, oldSuffix, "");
    }
    function maximumOverlap(string1, string2) {
      return string2.slice(0, overlapCount(string1, string2));
    }
    function overlapCount(a, b) {
      var startA = 0;
      if (a.length > b.length) {
        startA = a.length - b.length;
      }
      var endB = b.length;
      if (a.length < b.length) {
        endB = a.length;
      }
      var map = Array(endB);
      var k = 0;
      map[0] = 0;
      for (var j = 1; j < endB; j++) {
        if (b[j] == b[k]) {
          map[j] = map[k];
        } else {
          map[j] = k;
        }
        while (k > 0 && b[j] != b[k]) {
          k = map[k];
        }
        if (b[j] == b[k]) {
          k++;
        }
      }
      k = 0;
      for (var i = startA; i < a.length; i++) {
        while (k > 0 && a[i] != b[k]) {
          k = map[k];
        }
        if (a[i] == b[k]) {
          k++;
        }
      }
      return k;
    }
    function hasOnlyWinLineEndings(string) {
      return string.includes("\r\n") && !string.startsWith("\n") && !string.match(/[^\r]\n/);
    }
    function hasOnlyUnixLineEndings(string) {
      return !string.includes("\r\n") && string.includes("\n");
    }
    function trailingWs(string) {
      var i;
      for (i = string.length - 1; i >= 0; i--) {
        if (!string[i].match(/\s/)) {
          break;
        }
      }
      return string.substring(i + 1);
    }
    function leadingWs(string) {
      var match = string.match(/^\s*/);
      return match ? match[0] : "";
    }
  }
});

// node_modules/diff/libcjs/diff/word.js
var require_word = __commonJS({
  "node_modules/diff/libcjs/diff/word.js"(exports2) {
    "use strict";
    var __extends = exports2 && exports2.__extends || /* @__PURE__ */ (function() {
      var extendStatics = function(d, b) {
        extendStatics = Object.setPrototypeOf || { __proto__: [] } instanceof Array && function(d2, b2) {
          d2.__proto__ = b2;
        } || function(d2, b2) {
          for (var p in b2) if (Object.prototype.hasOwnProperty.call(b2, p)) d2[p] = b2[p];
        };
        return extendStatics(d, b);
      };
      return function(d, b) {
        if (typeof b !== "function" && b !== null)
          throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() {
          this.constructor = d;
        }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
      };
    })();
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.wordsWithSpaceDiff = exports2.wordDiff = void 0;
    exports2.diffWords = diffWords;
    exports2.diffWordsWithSpace = diffWordsWithSpace;
    var base_js_1 = require_base();
    var string_js_1 = require_string2();
    var extendedWordChars = "a-zA-Z0-9_\\u{C0}-\\u{FF}\\u{D8}-\\u{F6}\\u{F8}-\\u{2C6}\\u{2C8}-\\u{2D7}\\u{2DE}-\\u{2FF}\\u{1E00}-\\u{1EFF}";
    var tokenizeIncludingWhitespace = new RegExp("[".concat(extendedWordChars, "]+|\\s+|[^").concat(extendedWordChars, "]"), "ug");
    var WordDiff = (
      /** @class */
      (function(_super) {
        __extends(WordDiff2, _super);
        function WordDiff2() {
          return _super !== null && _super.apply(this, arguments) || this;
        }
        WordDiff2.prototype.equals = function(left, right, options) {
          if (options.ignoreCase) {
            left = left.toLowerCase();
            right = right.toLowerCase();
          }
          return left.trim() === right.trim();
        };
        WordDiff2.prototype.tokenize = function(value, options) {
          if (options === void 0) {
            options = {};
          }
          var parts;
          if (options.intlSegmenter) {
            var segmenter = options.intlSegmenter;
            if (segmenter.resolvedOptions().granularity != "word") {
              throw new Error('The segmenter passed must have a granularity of "word"');
            }
            parts = Array.from(segmenter.segment(value), function(segment) {
              return segment.segment;
            });
          } else {
            parts = value.match(tokenizeIncludingWhitespace) || [];
          }
          var tokens = [];
          var prevPart = null;
          parts.forEach(function(part) {
            if (/\s/.test(part)) {
              if (prevPart == null) {
                tokens.push(part);
              } else {
                tokens.push(tokens.pop() + part);
              }
            } else if (prevPart != null && /\s/.test(prevPart)) {
              if (tokens[tokens.length - 1] == prevPart) {
                tokens.push(tokens.pop() + part);
              } else {
                tokens.push(prevPart + part);
              }
            } else {
              tokens.push(part);
            }
            prevPart = part;
          });
          return tokens;
        };
        WordDiff2.prototype.join = function(tokens) {
          return tokens.map(function(token, i) {
            if (i == 0) {
              return token;
            } else {
              return token.replace(/^\s+/, "");
            }
          }).join("");
        };
        WordDiff2.prototype.postProcess = function(changes, options) {
          if (!changes || options.oneChangePerToken) {
            return changes;
          }
          var lastKeep = null;
          var insertion = null;
          var deletion = null;
          changes.forEach(function(change) {
            if (change.added) {
              insertion = change;
            } else if (change.removed) {
              deletion = change;
            } else {
              if (insertion || deletion) {
                dedupeWhitespaceInChangeObjects(lastKeep, deletion, insertion, change);
              }
              lastKeep = change;
              insertion = null;
              deletion = null;
            }
          });
          if (insertion || deletion) {
            dedupeWhitespaceInChangeObjects(lastKeep, deletion, insertion, null);
          }
          return changes;
        };
        return WordDiff2;
      })(base_js_1.default)
    );
    exports2.wordDiff = new WordDiff();
    function diffWords(oldStr, newStr, options) {
      if ((options === null || options === void 0 ? void 0 : options.ignoreWhitespace) != null && !options.ignoreWhitespace) {
        return diffWordsWithSpace(oldStr, newStr, options);
      }
      return exports2.wordDiff.diff(oldStr, newStr, options);
    }
    function dedupeWhitespaceInChangeObjects(startKeep, deletion, insertion, endKeep) {
      if (deletion && insertion) {
        var oldWsPrefix = (0, string_js_1.leadingWs)(deletion.value);
        var oldWsSuffix = (0, string_js_1.trailingWs)(deletion.value);
        var newWsPrefix = (0, string_js_1.leadingWs)(insertion.value);
        var newWsSuffix = (0, string_js_1.trailingWs)(insertion.value);
        if (startKeep) {
          var commonWsPrefix = (0, string_js_1.longestCommonPrefix)(oldWsPrefix, newWsPrefix);
          startKeep.value = (0, string_js_1.replaceSuffix)(startKeep.value, newWsPrefix, commonWsPrefix);
          deletion.value = (0, string_js_1.removePrefix)(deletion.value, commonWsPrefix);
          insertion.value = (0, string_js_1.removePrefix)(insertion.value, commonWsPrefix);
        }
        if (endKeep) {
          var commonWsSuffix = (0, string_js_1.longestCommonSuffix)(oldWsSuffix, newWsSuffix);
          endKeep.value = (0, string_js_1.replacePrefix)(endKeep.value, newWsSuffix, commonWsSuffix);
          deletion.value = (0, string_js_1.removeSuffix)(deletion.value, commonWsSuffix);
          insertion.value = (0, string_js_1.removeSuffix)(insertion.value, commonWsSuffix);
        }
      } else if (insertion) {
        if (startKeep) {
          var ws = (0, string_js_1.leadingWs)(insertion.value);
          insertion.value = insertion.value.substring(ws.length);
        }
        if (endKeep) {
          var ws = (0, string_js_1.leadingWs)(endKeep.value);
          endKeep.value = endKeep.value.substring(ws.length);
        }
      } else if (startKeep && endKeep) {
        var newWsFull = (0, string_js_1.leadingWs)(endKeep.value), delWsStart = (0, string_js_1.leadingWs)(deletion.value), delWsEnd = (0, string_js_1.trailingWs)(deletion.value);
        var newWsStart = (0, string_js_1.longestCommonPrefix)(newWsFull, delWsStart);
        deletion.value = (0, string_js_1.removePrefix)(deletion.value, newWsStart);
        var newWsEnd = (0, string_js_1.longestCommonSuffix)((0, string_js_1.removePrefix)(newWsFull, newWsStart), delWsEnd);
        deletion.value = (0, string_js_1.removeSuffix)(deletion.value, newWsEnd);
        endKeep.value = (0, string_js_1.replacePrefix)(endKeep.value, newWsFull, newWsEnd);
        startKeep.value = (0, string_js_1.replaceSuffix)(startKeep.value, newWsFull, newWsFull.slice(0, newWsFull.length - newWsEnd.length));
      } else if (endKeep) {
        var endKeepWsPrefix = (0, string_js_1.leadingWs)(endKeep.value);
        var deletionWsSuffix = (0, string_js_1.trailingWs)(deletion.value);
        var overlap = (0, string_js_1.maximumOverlap)(deletionWsSuffix, endKeepWsPrefix);
        deletion.value = (0, string_js_1.removeSuffix)(deletion.value, overlap);
      } else if (startKeep) {
        var startKeepWsSuffix = (0, string_js_1.trailingWs)(startKeep.value);
        var deletionWsPrefix = (0, string_js_1.leadingWs)(deletion.value);
        var overlap = (0, string_js_1.maximumOverlap)(startKeepWsSuffix, deletionWsPrefix);
        deletion.value = (0, string_js_1.removePrefix)(deletion.value, overlap);
      }
    }
    var WordsWithSpaceDiff = (
      /** @class */
      (function(_super) {
        __extends(WordsWithSpaceDiff2, _super);
        function WordsWithSpaceDiff2() {
          return _super !== null && _super.apply(this, arguments) || this;
        }
        WordsWithSpaceDiff2.prototype.tokenize = function(value) {
          var regex = new RegExp("(\\r?\\n)|[".concat(extendedWordChars, "]+|[^\\S\\n\\r]+|[^").concat(extendedWordChars, "]"), "ug");
          return value.match(regex) || [];
        };
        return WordsWithSpaceDiff2;
      })(base_js_1.default)
    );
    exports2.wordsWithSpaceDiff = new WordsWithSpaceDiff();
    function diffWordsWithSpace(oldStr, newStr, options) {
      return exports2.wordsWithSpaceDiff.diff(oldStr, newStr, options);
    }
  }
});

// node_modules/diff/libcjs/util/params.js
var require_params = __commonJS({
  "node_modules/diff/libcjs/util/params.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.generateOptions = generateOptions;
    function generateOptions(options, defaults) {
      if (typeof options === "function") {
        defaults.callback = options;
      } else if (options) {
        for (var name in options) {
          if (Object.prototype.hasOwnProperty.call(options, name)) {
            defaults[name] = options[name];
          }
        }
      }
      return defaults;
    }
  }
});

// node_modules/diff/libcjs/diff/line.js
var require_line = __commonJS({
  "node_modules/diff/libcjs/diff/line.js"(exports2) {
    "use strict";
    var __extends = exports2 && exports2.__extends || /* @__PURE__ */ (function() {
      var extendStatics = function(d, b) {
        extendStatics = Object.setPrototypeOf || { __proto__: [] } instanceof Array && function(d2, b2) {
          d2.__proto__ = b2;
        } || function(d2, b2) {
          for (var p in b2) if (Object.prototype.hasOwnProperty.call(b2, p)) d2[p] = b2[p];
        };
        return extendStatics(d, b);
      };
      return function(d, b) {
        if (typeof b !== "function" && b !== null)
          throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() {
          this.constructor = d;
        }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
      };
    })();
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.lineDiff = void 0;
    exports2.diffLines = diffLines;
    exports2.diffTrimmedLines = diffTrimmedLines;
    exports2.tokenize = tokenize;
    var base_js_1 = require_base();
    var params_js_1 = require_params();
    var LineDiff = (
      /** @class */
      (function(_super) {
        __extends(LineDiff2, _super);
        function LineDiff2() {
          var _this = _super !== null && _super.apply(this, arguments) || this;
          _this.tokenize = tokenize;
          return _this;
        }
        LineDiff2.prototype.equals = function(left, right, options) {
          if (options.ignoreWhitespace) {
            if (!options.newlineIsToken || !left.includes("\n")) {
              left = left.trim();
            }
            if (!options.newlineIsToken || !right.includes("\n")) {
              right = right.trim();
            }
          } else if (options.ignoreNewlineAtEof && !options.newlineIsToken) {
            if (left.endsWith("\n")) {
              left = left.slice(0, -1);
            }
            if (right.endsWith("\n")) {
              right = right.slice(0, -1);
            }
          }
          return _super.prototype.equals.call(this, left, right, options);
        };
        return LineDiff2;
      })(base_js_1.default)
    );
    exports2.lineDiff = new LineDiff();
    function diffLines(oldStr, newStr, options) {
      return exports2.lineDiff.diff(oldStr, newStr, options);
    }
    function diffTrimmedLines(oldStr, newStr, options) {
      options = (0, params_js_1.generateOptions)(options, { ignoreWhitespace: true });
      return exports2.lineDiff.diff(oldStr, newStr, options);
    }
    function tokenize(value, options) {
      if (options.stripTrailingCr) {
        value = value.replace(/\r\n/g, "\n");
      }
      var retLines = [], linesAndNewlines = value.split(/(\n|\r\n)/);
      if (!linesAndNewlines[linesAndNewlines.length - 1]) {
        linesAndNewlines.pop();
      }
      for (var i = 0; i < linesAndNewlines.length; i++) {
        var line = linesAndNewlines[i];
        if (i % 2 && !options.newlineIsToken) {
          retLines[retLines.length - 1] += line;
        } else {
          retLines.push(line);
        }
      }
      return retLines;
    }
  }
});

// node_modules/diff/libcjs/diff/sentence.js
var require_sentence = __commonJS({
  "node_modules/diff/libcjs/diff/sentence.js"(exports2) {
    "use strict";
    var __extends = exports2 && exports2.__extends || /* @__PURE__ */ (function() {
      var extendStatics = function(d, b) {
        extendStatics = Object.setPrototypeOf || { __proto__: [] } instanceof Array && function(d2, b2) {
          d2.__proto__ = b2;
        } || function(d2, b2) {
          for (var p in b2) if (Object.prototype.hasOwnProperty.call(b2, p)) d2[p] = b2[p];
        };
        return extendStatics(d, b);
      };
      return function(d, b) {
        if (typeof b !== "function" && b !== null)
          throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() {
          this.constructor = d;
        }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
      };
    })();
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.sentenceDiff = void 0;
    exports2.diffSentences = diffSentences;
    var base_js_1 = require_base();
    function isSentenceEndPunct(char) {
      return char == "." || char == "!" || char == "?";
    }
    var SentenceDiff = (
      /** @class */
      (function(_super) {
        __extends(SentenceDiff2, _super);
        function SentenceDiff2() {
          return _super !== null && _super.apply(this, arguments) || this;
        }
        SentenceDiff2.prototype.tokenize = function(value) {
          var _a;
          var result = [];
          var tokenStartI = 0;
          for (var i = 0; i < value.length; i++) {
            if (i == value.length - 1) {
              result.push(value.slice(tokenStartI));
              break;
            }
            if (isSentenceEndPunct(value[i]) && value[i + 1].match(/\s/)) {
              result.push(value.slice(tokenStartI, i + 1));
              i = tokenStartI = i + 1;
              while ((_a = value[i + 1]) === null || _a === void 0 ? void 0 : _a.match(/\s/)) {
                i++;
              }
              result.push(value.slice(tokenStartI, i + 1));
              tokenStartI = i + 1;
            }
          }
          return result;
        };
        return SentenceDiff2;
      })(base_js_1.default)
    );
    exports2.sentenceDiff = new SentenceDiff();
    function diffSentences(oldStr, newStr, options) {
      return exports2.sentenceDiff.diff(oldStr, newStr, options);
    }
  }
});

// node_modules/diff/libcjs/diff/css.js
var require_css = __commonJS({
  "node_modules/diff/libcjs/diff/css.js"(exports2) {
    "use strict";
    var __extends = exports2 && exports2.__extends || /* @__PURE__ */ (function() {
      var extendStatics = function(d, b) {
        extendStatics = Object.setPrototypeOf || { __proto__: [] } instanceof Array && function(d2, b2) {
          d2.__proto__ = b2;
        } || function(d2, b2) {
          for (var p in b2) if (Object.prototype.hasOwnProperty.call(b2, p)) d2[p] = b2[p];
        };
        return extendStatics(d, b);
      };
      return function(d, b) {
        if (typeof b !== "function" && b !== null)
          throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() {
          this.constructor = d;
        }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
      };
    })();
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.cssDiff = void 0;
    exports2.diffCss = diffCss;
    var base_js_1 = require_base();
    var CssDiff = (
      /** @class */
      (function(_super) {
        __extends(CssDiff2, _super);
        function CssDiff2() {
          return _super !== null && _super.apply(this, arguments) || this;
        }
        CssDiff2.prototype.tokenize = function(value) {
          return value.split(/([{}:;,]|\s+)/);
        };
        return CssDiff2;
      })(base_js_1.default)
    );
    exports2.cssDiff = new CssDiff();
    function diffCss(oldStr, newStr, options) {
      return exports2.cssDiff.diff(oldStr, newStr, options);
    }
  }
});

// node_modules/diff/libcjs/diff/json.js
var require_json = __commonJS({
  "node_modules/diff/libcjs/diff/json.js"(exports2) {
    "use strict";
    var __extends = exports2 && exports2.__extends || /* @__PURE__ */ (function() {
      var extendStatics = function(d, b) {
        extendStatics = Object.setPrototypeOf || { __proto__: [] } instanceof Array && function(d2, b2) {
          d2.__proto__ = b2;
        } || function(d2, b2) {
          for (var p in b2) if (Object.prototype.hasOwnProperty.call(b2, p)) d2[p] = b2[p];
        };
        return extendStatics(d, b);
      };
      return function(d, b) {
        if (typeof b !== "function" && b !== null)
          throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() {
          this.constructor = d;
        }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
      };
    })();
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.jsonDiff = void 0;
    exports2.diffJson = diffJson;
    exports2.canonicalize = canonicalize;
    var base_js_1 = require_base();
    var line_js_1 = require_line();
    var JsonDiff = (
      /** @class */
      (function(_super) {
        __extends(JsonDiff2, _super);
        function JsonDiff2() {
          var _this = _super !== null && _super.apply(this, arguments) || this;
          _this.tokenize = line_js_1.tokenize;
          return _this;
        }
        Object.defineProperty(JsonDiff2.prototype, "useLongestToken", {
          get: function() {
            return true;
          },
          enumerable: false,
          configurable: true
        });
        JsonDiff2.prototype.castInput = function(value, options) {
          var undefinedReplacement = options.undefinedReplacement, _a = options.stringifyReplacer, stringifyReplacer = _a === void 0 ? function(k, v) {
            return typeof v === "undefined" ? undefinedReplacement : v;
          } : _a;
          return typeof value === "string" ? value : JSON.stringify(canonicalize(value, null, null, stringifyReplacer), null, "  ");
        };
        JsonDiff2.prototype.equals = function(left, right, options) {
          return _super.prototype.equals.call(this, left.replace(/,([\r\n])/g, "$1"), right.replace(/,([\r\n])/g, "$1"), options);
        };
        return JsonDiff2;
      })(base_js_1.default)
    );
    exports2.jsonDiff = new JsonDiff();
    function diffJson(oldStr, newStr, options) {
      return exports2.jsonDiff.diff(oldStr, newStr, options);
    }
    function canonicalize(obj, stack, replacementStack, replacer, key) {
      stack = stack || [];
      replacementStack = replacementStack || [];
      if (replacer) {
        obj = replacer(key === void 0 ? "" : key, obj);
      }
      var i;
      for (i = 0; i < stack.length; i += 1) {
        if (stack[i] === obj) {
          return replacementStack[i];
        }
      }
      var canonicalizedObj;
      if ("[object Array]" === Object.prototype.toString.call(obj)) {
        stack.push(obj);
        canonicalizedObj = new Array(obj.length);
        replacementStack.push(canonicalizedObj);
        for (i = 0; i < obj.length; i += 1) {
          canonicalizedObj[i] = canonicalize(obj[i], stack, replacementStack, replacer, String(i));
        }
        stack.pop();
        replacementStack.pop();
        return canonicalizedObj;
      }
      if (obj && obj.toJSON) {
        obj = obj.toJSON();
      }
      if (typeof obj === "object" && obj !== null) {
        stack.push(obj);
        canonicalizedObj = {};
        replacementStack.push(canonicalizedObj);
        var sortedKeys = [];
        var key_1;
        for (key_1 in obj) {
          if (Object.prototype.hasOwnProperty.call(obj, key_1)) {
            sortedKeys.push(key_1);
          }
        }
        sortedKeys.sort();
        for (i = 0; i < sortedKeys.length; i += 1) {
          key_1 = sortedKeys[i];
          canonicalizedObj[key_1] = canonicalize(obj[key_1], stack, replacementStack, replacer, key_1);
        }
        stack.pop();
        replacementStack.pop();
      } else {
        canonicalizedObj = obj;
      }
      return canonicalizedObj;
    }
  }
});

// node_modules/diff/libcjs/diff/array.js
var require_array = __commonJS({
  "node_modules/diff/libcjs/diff/array.js"(exports2) {
    "use strict";
    var __extends = exports2 && exports2.__extends || /* @__PURE__ */ (function() {
      var extendStatics = function(d, b) {
        extendStatics = Object.setPrototypeOf || { __proto__: [] } instanceof Array && function(d2, b2) {
          d2.__proto__ = b2;
        } || function(d2, b2) {
          for (var p in b2) if (Object.prototype.hasOwnProperty.call(b2, p)) d2[p] = b2[p];
        };
        return extendStatics(d, b);
      };
      return function(d, b) {
        if (typeof b !== "function" && b !== null)
          throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() {
          this.constructor = d;
        }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
      };
    })();
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.arrayDiff = void 0;
    exports2.diffArrays = diffArrays;
    var base_js_1 = require_base();
    var ArrayDiff = (
      /** @class */
      (function(_super) {
        __extends(ArrayDiff2, _super);
        function ArrayDiff2() {
          return _super !== null && _super.apply(this, arguments) || this;
        }
        ArrayDiff2.prototype.tokenize = function(value) {
          return value.slice();
        };
        ArrayDiff2.prototype.join = function(value) {
          return value;
        };
        ArrayDiff2.prototype.removeEmpty = function(value) {
          return value;
        };
        return ArrayDiff2;
      })(base_js_1.default)
    );
    exports2.arrayDiff = new ArrayDiff();
    function diffArrays(oldArr, newArr, options) {
      return exports2.arrayDiff.diff(oldArr, newArr, options);
    }
  }
});

// node_modules/diff/libcjs/patch/line-endings.js
var require_line_endings = __commonJS({
  "node_modules/diff/libcjs/patch/line-endings.js"(exports2) {
    "use strict";
    var __assign = exports2 && exports2.__assign || function() {
      __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
          s = arguments[i];
          for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
            t[p] = s[p];
        }
        return t;
      };
      return __assign.apply(this, arguments);
    };
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.unixToWin = unixToWin;
    exports2.winToUnix = winToUnix;
    exports2.isUnix = isUnix;
    exports2.isWin = isWin;
    function unixToWin(patch) {
      if (Array.isArray(patch)) {
        return patch.map(function(p) {
          return unixToWin(p);
        });
      }
      return __assign(__assign({}, patch), { hunks: patch.hunks.map(function(hunk) {
        return __assign(__assign({}, hunk), { lines: hunk.lines.map(function(line, i) {
          var _a;
          return line.startsWith("\\") || line.endsWith("\r") || ((_a = hunk.lines[i + 1]) === null || _a === void 0 ? void 0 : _a.startsWith("\\")) ? line : line + "\r";
        }) });
      }) });
    }
    function winToUnix(patch) {
      if (Array.isArray(patch)) {
        return patch.map(function(p) {
          return winToUnix(p);
        });
      }
      return __assign(__assign({}, patch), { hunks: patch.hunks.map(function(hunk) {
        return __assign(__assign({}, hunk), { lines: hunk.lines.map(function(line) {
          return line.endsWith("\r") ? line.substring(0, line.length - 1) : line;
        }) });
      }) });
    }
    function isUnix(patch) {
      if (!Array.isArray(patch)) {
        patch = [patch];
      }
      return !patch.some(function(index) {
        return index.hunks.some(function(hunk) {
          return hunk.lines.some(function(line) {
            return !line.startsWith("\\") && line.endsWith("\r");
          });
        });
      });
    }
    function isWin(patch) {
      if (!Array.isArray(patch)) {
        patch = [patch];
      }
      return patch.some(function(index) {
        return index.hunks.some(function(hunk) {
          return hunk.lines.some(function(line) {
            return line.endsWith("\r");
          });
        });
      }) && patch.every(function(index) {
        return index.hunks.every(function(hunk) {
          return hunk.lines.every(function(line, i) {
            var _a;
            return line.startsWith("\\") || line.endsWith("\r") || ((_a = hunk.lines[i + 1]) === null || _a === void 0 ? void 0 : _a.startsWith("\\"));
          });
        });
      });
    }
  }
});

// node_modules/diff/libcjs/patch/parse.js
var require_parse = __commonJS({
  "node_modules/diff/libcjs/patch/parse.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.parsePatch = parsePatch;
    function parsePatch(uniDiff) {
      var diffstr = uniDiff.split(/\n/), list = [];
      var i = 0;
      function parseIndex() {
        var index = {};
        list.push(index);
        while (i < diffstr.length) {
          var line = diffstr[i];
          if (/^(---|\+\+\+|@@)\s/.test(line)) {
            break;
          }
          var header = /^(?:Index:|diff(?: -r \w+)+)\s+(.+?)\s*$/.exec(line);
          if (header) {
            index.index = header[1];
          }
          i++;
        }
        parseFileHeader(index);
        parseFileHeader(index);
        index.hunks = [];
        while (i < diffstr.length) {
          var line = diffstr[i];
          if (/^(Index:\s|diff\s|---\s|\+\+\+\s|===================================================================)/.test(line)) {
            break;
          } else if (/^@@/.test(line)) {
            index.hunks.push(parseHunk());
          } else if (line) {
            throw new Error("Unknown line " + (i + 1) + " " + JSON.stringify(line));
          } else {
            i++;
          }
        }
      }
      function parseFileHeader(index) {
        var fileHeader = /^(---|\+\+\+)\s+(.*)\r?$/.exec(diffstr[i]);
        if (fileHeader) {
          var data = fileHeader[2].split("	", 2), header = (data[1] || "").trim();
          var fileName = data[0].replace(/\\\\/g, "\\");
          if (/^".*"$/.test(fileName)) {
            fileName = fileName.substr(1, fileName.length - 2);
          }
          if (fileHeader[1] === "---") {
            index.oldFileName = fileName;
            index.oldHeader = header;
          } else {
            index.newFileName = fileName;
            index.newHeader = header;
          }
          i++;
        }
      }
      function parseHunk() {
        var _a;
        var chunkHeaderIndex = i, chunkHeaderLine = diffstr[i++], chunkHeader = chunkHeaderLine.split(/@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
        var hunk = {
          oldStart: +chunkHeader[1],
          oldLines: typeof chunkHeader[2] === "undefined" ? 1 : +chunkHeader[2],
          newStart: +chunkHeader[3],
          newLines: typeof chunkHeader[4] === "undefined" ? 1 : +chunkHeader[4],
          lines: []
        };
        if (hunk.oldLines === 0) {
          hunk.oldStart += 1;
        }
        if (hunk.newLines === 0) {
          hunk.newStart += 1;
        }
        var addCount = 0, removeCount = 0;
        for (; i < diffstr.length && (removeCount < hunk.oldLines || addCount < hunk.newLines || ((_a = diffstr[i]) === null || _a === void 0 ? void 0 : _a.startsWith("\\"))); i++) {
          var operation = diffstr[i].length == 0 && i != diffstr.length - 1 ? " " : diffstr[i][0];
          if (operation === "+" || operation === "-" || operation === " " || operation === "\\") {
            hunk.lines.push(diffstr[i]);
            if (operation === "+") {
              addCount++;
            } else if (operation === "-") {
              removeCount++;
            } else if (operation === " ") {
              addCount++;
              removeCount++;
            }
          } else {
            throw new Error("Hunk at line ".concat(chunkHeaderIndex + 1, " contained invalid line ").concat(diffstr[i]));
          }
        }
        if (!addCount && hunk.newLines === 1) {
          hunk.newLines = 0;
        }
        if (!removeCount && hunk.oldLines === 1) {
          hunk.oldLines = 0;
        }
        if (addCount !== hunk.newLines) {
          throw new Error("Added line count did not match for hunk at line " + (chunkHeaderIndex + 1));
        }
        if (removeCount !== hunk.oldLines) {
          throw new Error("Removed line count did not match for hunk at line " + (chunkHeaderIndex + 1));
        }
        return hunk;
      }
      while (i < diffstr.length) {
        parseIndex();
      }
      return list;
    }
  }
});

// node_modules/diff/libcjs/util/distance-iterator.js
var require_distance_iterator = __commonJS({
  "node_modules/diff/libcjs/util/distance-iterator.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.default = default_1;
    function default_1(start, minLine, maxLine) {
      var wantForward = true, backwardExhausted = false, forwardExhausted = false, localOffset = 1;
      return function iterator() {
        if (wantForward && !forwardExhausted) {
          if (backwardExhausted) {
            localOffset++;
          } else {
            wantForward = false;
          }
          if (start + localOffset <= maxLine) {
            return start + localOffset;
          }
          forwardExhausted = true;
        }
        if (!backwardExhausted) {
          if (!forwardExhausted) {
            wantForward = true;
          }
          if (minLine <= start - localOffset) {
            return start - localOffset++;
          }
          backwardExhausted = true;
          return iterator();
        }
        return void 0;
      };
    }
  }
});

// node_modules/diff/libcjs/patch/apply.js
var require_apply = __commonJS({
  "node_modules/diff/libcjs/patch/apply.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.applyPatch = applyPatch;
    exports2.applyPatches = applyPatches;
    var string_js_1 = require_string2();
    var line_endings_js_1 = require_line_endings();
    var parse_js_1 = require_parse();
    var distance_iterator_js_1 = require_distance_iterator();
    function applyPatch(source, patch, options) {
      if (options === void 0) {
        options = {};
      }
      var patches;
      if (typeof patch === "string") {
        patches = (0, parse_js_1.parsePatch)(patch);
      } else if (Array.isArray(patch)) {
        patches = patch;
      } else {
        patches = [patch];
      }
      if (patches.length > 1) {
        throw new Error("applyPatch only works with a single input.");
      }
      return applyStructuredPatch(source, patches[0], options);
    }
    function applyStructuredPatch(source, patch, options) {
      if (options === void 0) {
        options = {};
      }
      if (options.autoConvertLineEndings || options.autoConvertLineEndings == null) {
        if ((0, string_js_1.hasOnlyWinLineEndings)(source) && (0, line_endings_js_1.isUnix)(patch)) {
          patch = (0, line_endings_js_1.unixToWin)(patch);
        } else if ((0, string_js_1.hasOnlyUnixLineEndings)(source) && (0, line_endings_js_1.isWin)(patch)) {
          patch = (0, line_endings_js_1.winToUnix)(patch);
        }
      }
      var lines = source.split("\n"), hunks = patch.hunks, compareLine = options.compareLine || (function(lineNumber, line2, operation, patchContent) {
        return line2 === patchContent;
      }), fuzzFactor = options.fuzzFactor || 0;
      var minLine = 0;
      if (fuzzFactor < 0 || !Number.isInteger(fuzzFactor)) {
        throw new Error("fuzzFactor must be a non-negative integer");
      }
      if (!hunks.length) {
        return source;
      }
      var prevLine = "", removeEOFNL = false, addEOFNL = false;
      for (var i = 0; i < hunks[hunks.length - 1].lines.length; i++) {
        var line = hunks[hunks.length - 1].lines[i];
        if (line[0] == "\\") {
          if (prevLine[0] == "+") {
            removeEOFNL = true;
          } else if (prevLine[0] == "-") {
            addEOFNL = true;
          }
        }
        prevLine = line;
      }
      if (removeEOFNL) {
        if (addEOFNL) {
          if (!fuzzFactor && lines[lines.length - 1] == "") {
            return false;
          }
        } else if (lines[lines.length - 1] == "") {
          lines.pop();
        } else if (!fuzzFactor) {
          return false;
        }
      } else if (addEOFNL) {
        if (lines[lines.length - 1] != "") {
          lines.push("");
        } else if (!fuzzFactor) {
          return false;
        }
      }
      function applyHunk(hunkLines, toPos2, maxErrors2, hunkLinesI, lastContextLineMatched, patchedLines, patchedLinesLength) {
        if (hunkLinesI === void 0) {
          hunkLinesI = 0;
        }
        if (lastContextLineMatched === void 0) {
          lastContextLineMatched = true;
        }
        if (patchedLines === void 0) {
          patchedLines = [];
        }
        if (patchedLinesLength === void 0) {
          patchedLinesLength = 0;
        }
        var nConsecutiveOldContextLines = 0;
        var nextContextLineMustMatch = false;
        for (; hunkLinesI < hunkLines.length; hunkLinesI++) {
          var hunkLine = hunkLines[hunkLinesI], operation = hunkLine.length > 0 ? hunkLine[0] : " ", content = hunkLine.length > 0 ? hunkLine.substr(1) : hunkLine;
          if (operation === "-") {
            if (compareLine(toPos2 + 1, lines[toPos2], operation, content)) {
              toPos2++;
              nConsecutiveOldContextLines = 0;
            } else {
              if (!maxErrors2 || lines[toPos2] == null) {
                return null;
              }
              patchedLines[patchedLinesLength] = lines[toPos2];
              return applyHunk(hunkLines, toPos2 + 1, maxErrors2 - 1, hunkLinesI, false, patchedLines, patchedLinesLength + 1);
            }
          }
          if (operation === "+") {
            if (!lastContextLineMatched) {
              return null;
            }
            patchedLines[patchedLinesLength] = content;
            patchedLinesLength++;
            nConsecutiveOldContextLines = 0;
            nextContextLineMustMatch = true;
          }
          if (operation === " ") {
            nConsecutiveOldContextLines++;
            patchedLines[patchedLinesLength] = lines[toPos2];
            if (compareLine(toPos2 + 1, lines[toPos2], operation, content)) {
              patchedLinesLength++;
              lastContextLineMatched = true;
              nextContextLineMustMatch = false;
              toPos2++;
            } else {
              if (nextContextLineMustMatch || !maxErrors2) {
                return null;
              }
              return lines[toPos2] && (applyHunk(hunkLines, toPos2 + 1, maxErrors2 - 1, hunkLinesI + 1, false, patchedLines, patchedLinesLength + 1) || applyHunk(hunkLines, toPos2 + 1, maxErrors2 - 1, hunkLinesI, false, patchedLines, patchedLinesLength + 1)) || applyHunk(hunkLines, toPos2, maxErrors2 - 1, hunkLinesI + 1, false, patchedLines, patchedLinesLength);
            }
          }
        }
        patchedLinesLength -= nConsecutiveOldContextLines;
        toPos2 -= nConsecutiveOldContextLines;
        patchedLines.length = patchedLinesLength;
        return {
          patchedLines,
          oldLineLastI: toPos2 - 1
        };
      }
      var resultLines = [];
      var prevHunkOffset = 0;
      for (var i = 0; i < hunks.length; i++) {
        var hunk = hunks[i];
        var hunkResult = void 0;
        var maxLine = lines.length - hunk.oldLines + fuzzFactor;
        var toPos = void 0;
        for (var maxErrors = 0; maxErrors <= fuzzFactor; maxErrors++) {
          toPos = hunk.oldStart + prevHunkOffset - 1;
          var iterator = (0, distance_iterator_js_1.default)(toPos, minLine, maxLine);
          for (; toPos !== void 0; toPos = iterator()) {
            hunkResult = applyHunk(hunk.lines, toPos, maxErrors);
            if (hunkResult) {
              break;
            }
          }
          if (hunkResult) {
            break;
          }
        }
        if (!hunkResult) {
          return false;
        }
        for (var i_1 = minLine; i_1 < toPos; i_1++) {
          resultLines.push(lines[i_1]);
        }
        for (var i_2 = 0; i_2 < hunkResult.patchedLines.length; i_2++) {
          var line = hunkResult.patchedLines[i_2];
          resultLines.push(line);
        }
        minLine = hunkResult.oldLineLastI + 1;
        prevHunkOffset = toPos + 1 - hunk.oldStart;
      }
      for (var i = minLine; i < lines.length; i++) {
        resultLines.push(lines[i]);
      }
      return resultLines.join("\n");
    }
    function applyPatches(uniDiff, options) {
      var spDiff = typeof uniDiff === "string" ? (0, parse_js_1.parsePatch)(uniDiff) : uniDiff;
      var currentIndex = 0;
      function processIndex() {
        var index = spDiff[currentIndex++];
        if (!index) {
          return options.complete();
        }
        options.loadFile(index, function(err, data) {
          if (err) {
            return options.complete(err);
          }
          var updatedContent = applyPatch(data, index, options);
          options.patched(index, updatedContent, function(err2) {
            if (err2) {
              return options.complete(err2);
            }
            processIndex();
          });
        });
      }
      processIndex();
    }
  }
});

// node_modules/diff/libcjs/patch/reverse.js
var require_reverse = __commonJS({
  "node_modules/diff/libcjs/patch/reverse.js"(exports2) {
    "use strict";
    var __assign = exports2 && exports2.__assign || function() {
      __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
          s = arguments[i];
          for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
            t[p] = s[p];
        }
        return t;
      };
      return __assign.apply(this, arguments);
    };
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.reversePatch = reversePatch;
    function reversePatch(structuredPatch) {
      if (Array.isArray(structuredPatch)) {
        return structuredPatch.map(function(patch) {
          return reversePatch(patch);
        }).reverse();
      }
      return __assign(__assign({}, structuredPatch), { oldFileName: structuredPatch.newFileName, oldHeader: structuredPatch.newHeader, newFileName: structuredPatch.oldFileName, newHeader: structuredPatch.oldHeader, hunks: structuredPatch.hunks.map(function(hunk) {
        return {
          oldLines: hunk.newLines,
          oldStart: hunk.newStart,
          newLines: hunk.oldLines,
          newStart: hunk.oldStart,
          lines: hunk.lines.map(function(l) {
            if (l.startsWith("-")) {
              return "+".concat(l.slice(1));
            }
            if (l.startsWith("+")) {
              return "-".concat(l.slice(1));
            }
            return l;
          })
        };
      }) });
    }
  }
});

// node_modules/diff/libcjs/patch/create.js
var require_create = __commonJS({
  "node_modules/diff/libcjs/patch/create.js"(exports2) {
    "use strict";
    var __assign = exports2 && exports2.__assign || function() {
      __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
          s = arguments[i];
          for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
            t[p] = s[p];
        }
        return t;
      };
      return __assign.apply(this, arguments);
    };
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.structuredPatch = structuredPatch;
    exports2.formatPatch = formatPatch;
    exports2.createTwoFilesPatch = createTwoFilesPatch;
    exports2.createPatch = createPatch;
    var line_js_1 = require_line();
    function structuredPatch(oldFileName, newFileName, oldStr, newStr, oldHeader, newHeader, options) {
      var optionsObj;
      if (!options) {
        optionsObj = {};
      } else if (typeof options === "function") {
        optionsObj = { callback: options };
      } else {
        optionsObj = options;
      }
      if (typeof optionsObj.context === "undefined") {
        optionsObj.context = 4;
      }
      var context = optionsObj.context;
      if (optionsObj.newlineIsToken) {
        throw new Error("newlineIsToken may not be used with patch-generation functions, only with diffing functions");
      }
      if (!optionsObj.callback) {
        return diffLinesResultToPatch((0, line_js_1.diffLines)(oldStr, newStr, optionsObj));
      } else {
        var callback_1 = optionsObj.callback;
        (0, line_js_1.diffLines)(oldStr, newStr, __assign(__assign({}, optionsObj), { callback: function(diff) {
          var patch = diffLinesResultToPatch(diff);
          callback_1(patch);
        } }));
      }
      function diffLinesResultToPatch(diff) {
        if (!diff) {
          return;
        }
        diff.push({ value: "", lines: [] });
        function contextLines(lines2) {
          return lines2.map(function(entry) {
            return " " + entry;
          });
        }
        var hunks = [];
        var oldRangeStart = 0, newRangeStart = 0, curRange = [], oldLine = 1, newLine = 1;
        for (var i = 0; i < diff.length; i++) {
          var current = diff[i], lines = current.lines || splitLines(current.value);
          current.lines = lines;
          if (current.added || current.removed) {
            if (!oldRangeStart) {
              var prev = diff[i - 1];
              oldRangeStart = oldLine;
              newRangeStart = newLine;
              if (prev) {
                curRange = context > 0 ? contextLines(prev.lines.slice(-context)) : [];
                oldRangeStart -= curRange.length;
                newRangeStart -= curRange.length;
              }
            }
            for (var _i = 0, lines_1 = lines; _i < lines_1.length; _i++) {
              var line = lines_1[_i];
              curRange.push((current.added ? "+" : "-") + line);
            }
            if (current.added) {
              newLine += lines.length;
            } else {
              oldLine += lines.length;
            }
          } else {
            if (oldRangeStart) {
              if (lines.length <= context * 2 && i < diff.length - 2) {
                for (var _a = 0, _b = contextLines(lines); _a < _b.length; _a++) {
                  var line = _b[_a];
                  curRange.push(line);
                }
              } else {
                var contextSize = Math.min(lines.length, context);
                for (var _c = 0, _d = contextLines(lines.slice(0, contextSize)); _c < _d.length; _c++) {
                  var line = _d[_c];
                  curRange.push(line);
                }
                var hunk = {
                  oldStart: oldRangeStart,
                  oldLines: oldLine - oldRangeStart + contextSize,
                  newStart: newRangeStart,
                  newLines: newLine - newRangeStart + contextSize,
                  lines: curRange
                };
                hunks.push(hunk);
                oldRangeStart = 0;
                newRangeStart = 0;
                curRange = [];
              }
            }
            oldLine += lines.length;
            newLine += lines.length;
          }
        }
        for (var _e = 0, hunks_1 = hunks; _e < hunks_1.length; _e++) {
          var hunk = hunks_1[_e];
          for (var i = 0; i < hunk.lines.length; i++) {
            if (hunk.lines[i].endsWith("\n")) {
              hunk.lines[i] = hunk.lines[i].slice(0, -1);
            } else {
              hunk.lines.splice(i + 1, 0, "\\ No newline at end of file");
              i++;
            }
          }
        }
        return {
          oldFileName,
          newFileName,
          oldHeader,
          newHeader,
          hunks
        };
      }
    }
    function formatPatch(patch) {
      if (Array.isArray(patch)) {
        return patch.map(formatPatch).join("\n");
      }
      var ret = [];
      if (patch.oldFileName == patch.newFileName) {
        ret.push("Index: " + patch.oldFileName);
      }
      ret.push("===================================================================");
      ret.push("--- " + patch.oldFileName + (typeof patch.oldHeader === "undefined" ? "" : "	" + patch.oldHeader));
      ret.push("+++ " + patch.newFileName + (typeof patch.newHeader === "undefined" ? "" : "	" + patch.newHeader));
      for (var i = 0; i < patch.hunks.length; i++) {
        var hunk = patch.hunks[i];
        if (hunk.oldLines === 0) {
          hunk.oldStart -= 1;
        }
        if (hunk.newLines === 0) {
          hunk.newStart -= 1;
        }
        ret.push("@@ -" + hunk.oldStart + "," + hunk.oldLines + " +" + hunk.newStart + "," + hunk.newLines + " @@");
        for (var _i = 0, _a = hunk.lines; _i < _a.length; _i++) {
          var line = _a[_i];
          ret.push(line);
        }
      }
      return ret.join("\n") + "\n";
    }
    function createTwoFilesPatch(oldFileName, newFileName, oldStr, newStr, oldHeader, newHeader, options) {
      if (typeof options === "function") {
        options = { callback: options };
      }
      if (!(options === null || options === void 0 ? void 0 : options.callback)) {
        var patchObj = structuredPatch(oldFileName, newFileName, oldStr, newStr, oldHeader, newHeader, options);
        if (!patchObj) {
          return;
        }
        return formatPatch(patchObj);
      } else {
        var callback_2 = options.callback;
        structuredPatch(oldFileName, newFileName, oldStr, newStr, oldHeader, newHeader, __assign(__assign({}, options), { callback: function(patchObj2) {
          if (!patchObj2) {
            callback_2(void 0);
          } else {
            callback_2(formatPatch(patchObj2));
          }
        } }));
      }
    }
    function createPatch(fileName, oldStr, newStr, oldHeader, newHeader, options) {
      return createTwoFilesPatch(fileName, fileName, oldStr, newStr, oldHeader, newHeader, options);
    }
    function splitLines(text) {
      var hasTrailingNl = text.endsWith("\n");
      var result = text.split("\n").map(function(line) {
        return line + "\n";
      });
      if (hasTrailingNl) {
        result.pop();
      } else {
        result.push(result.pop().slice(0, -1));
      }
      return result;
    }
  }
});

// node_modules/diff/libcjs/convert/dmp.js
var require_dmp = __commonJS({
  "node_modules/diff/libcjs/convert/dmp.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.convertChangesToDMP = convertChangesToDMP;
    function convertChangesToDMP(changes) {
      var ret = [];
      var change, operation;
      for (var i = 0; i < changes.length; i++) {
        change = changes[i];
        if (change.added) {
          operation = 1;
        } else if (change.removed) {
          operation = -1;
        } else {
          operation = 0;
        }
        ret.push([operation, change.value]);
      }
      return ret;
    }
  }
});

// node_modules/diff/libcjs/convert/xml.js
var require_xml = __commonJS({
  "node_modules/diff/libcjs/convert/xml.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.convertChangesToXML = convertChangesToXML;
    function convertChangesToXML(changes) {
      var ret = [];
      for (var i = 0; i < changes.length; i++) {
        var change = changes[i];
        if (change.added) {
          ret.push("<ins>");
        } else if (change.removed) {
          ret.push("<del>");
        }
        ret.push(escapeHTML(change.value));
        if (change.added) {
          ret.push("</ins>");
        } else if (change.removed) {
          ret.push("</del>");
        }
      }
      return ret.join("");
    }
    function escapeHTML(s) {
      var n = s;
      n = n.replace(/&/g, "&amp;");
      n = n.replace(/</g, "&lt;");
      n = n.replace(/>/g, "&gt;");
      n = n.replace(/"/g, "&quot;");
      return n;
    }
  }
});

// node_modules/diff/libcjs/index.js
var require_libcjs = __commonJS({
  "node_modules/diff/libcjs/index.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    exports2.canonicalize = exports2.convertChangesToXML = exports2.convertChangesToDMP = exports2.reversePatch = exports2.parsePatch = exports2.applyPatches = exports2.applyPatch = exports2.formatPatch = exports2.createPatch = exports2.createTwoFilesPatch = exports2.structuredPatch = exports2.arrayDiff = exports2.diffArrays = exports2.jsonDiff = exports2.diffJson = exports2.cssDiff = exports2.diffCss = exports2.sentenceDiff = exports2.diffSentences = exports2.diffTrimmedLines = exports2.lineDiff = exports2.diffLines = exports2.wordsWithSpaceDiff = exports2.diffWordsWithSpace = exports2.wordDiff = exports2.diffWords = exports2.characterDiff = exports2.diffChars = exports2.Diff = void 0;
    var base_js_1 = require_base();
    exports2.Diff = base_js_1.default;
    var character_js_1 = require_character();
    Object.defineProperty(exports2, "diffChars", { enumerable: true, get: function() {
      return character_js_1.diffChars;
    } });
    Object.defineProperty(exports2, "characterDiff", { enumerable: true, get: function() {
      return character_js_1.characterDiff;
    } });
    var word_js_1 = require_word();
    Object.defineProperty(exports2, "diffWords", { enumerable: true, get: function() {
      return word_js_1.diffWords;
    } });
    Object.defineProperty(exports2, "diffWordsWithSpace", { enumerable: true, get: function() {
      return word_js_1.diffWordsWithSpace;
    } });
    Object.defineProperty(exports2, "wordDiff", { enumerable: true, get: function() {
      return word_js_1.wordDiff;
    } });
    Object.defineProperty(exports2, "wordsWithSpaceDiff", { enumerable: true, get: function() {
      return word_js_1.wordsWithSpaceDiff;
    } });
    var line_js_1 = require_line();
    Object.defineProperty(exports2, "diffLines", { enumerable: true, get: function() {
      return line_js_1.diffLines;
    } });
    Object.defineProperty(exports2, "diffTrimmedLines", { enumerable: true, get: function() {
      return line_js_1.diffTrimmedLines;
    } });
    Object.defineProperty(exports2, "lineDiff", { enumerable: true, get: function() {
      return line_js_1.lineDiff;
    } });
    var sentence_js_1 = require_sentence();
    Object.defineProperty(exports2, "diffSentences", { enumerable: true, get: function() {
      return sentence_js_1.diffSentences;
    } });
    Object.defineProperty(exports2, "sentenceDiff", { enumerable: true, get: function() {
      return sentence_js_1.sentenceDiff;
    } });
    var css_js_1 = require_css();
    Object.defineProperty(exports2, "diffCss", { enumerable: true, get: function() {
      return css_js_1.diffCss;
    } });
    Object.defineProperty(exports2, "cssDiff", { enumerable: true, get: function() {
      return css_js_1.cssDiff;
    } });
    var json_js_1 = require_json();
    Object.defineProperty(exports2, "diffJson", { enumerable: true, get: function() {
      return json_js_1.diffJson;
    } });
    Object.defineProperty(exports2, "canonicalize", { enumerable: true, get: function() {
      return json_js_1.canonicalize;
    } });
    Object.defineProperty(exports2, "jsonDiff", { enumerable: true, get: function() {
      return json_js_1.jsonDiff;
    } });
    var array_js_1 = require_array();
    Object.defineProperty(exports2, "diffArrays", { enumerable: true, get: function() {
      return array_js_1.diffArrays;
    } });
    Object.defineProperty(exports2, "arrayDiff", { enumerable: true, get: function() {
      return array_js_1.arrayDiff;
    } });
    var apply_js_1 = require_apply();
    Object.defineProperty(exports2, "applyPatch", { enumerable: true, get: function() {
      return apply_js_1.applyPatch;
    } });
    Object.defineProperty(exports2, "applyPatches", { enumerable: true, get: function() {
      return apply_js_1.applyPatches;
    } });
    var parse_js_1 = require_parse();
    Object.defineProperty(exports2, "parsePatch", { enumerable: true, get: function() {
      return parse_js_1.parsePatch;
    } });
    var reverse_js_1 = require_reverse();
    Object.defineProperty(exports2, "reversePatch", { enumerable: true, get: function() {
      return reverse_js_1.reversePatch;
    } });
    var create_js_1 = require_create();
    Object.defineProperty(exports2, "structuredPatch", { enumerable: true, get: function() {
      return create_js_1.structuredPatch;
    } });
    Object.defineProperty(exports2, "createTwoFilesPatch", { enumerable: true, get: function() {
      return create_js_1.createTwoFilesPatch;
    } });
    Object.defineProperty(exports2, "createPatch", { enumerable: true, get: function() {
      return create_js_1.createPatch;
    } });
    Object.defineProperty(exports2, "formatPatch", { enumerable: true, get: function() {
      return create_js_1.formatPatch;
    } });
    var dmp_js_1 = require_dmp();
    Object.defineProperty(exports2, "convertChangesToDMP", { enumerable: true, get: function() {
      return dmp_js_1.convertChangesToDMP;
    } });
    var xml_js_1 = require_xml();
    Object.defineProperty(exports2, "convertChangesToXML", { enumerable: true, get: function() {
      return xml_js_1.convertChangesToXML;
    } });
  }
});

// node_modules/jsbn/index.js
var require_jsbn = __commonJS({
  "node_modules/jsbn/index.js"(exports2, module2) {
    (function() {
      var dbits;
      var canary = 244837814094590;
      var j_lm = (canary & 16777215) == 15715070;
      function BigInteger(a, b, c) {
        if (a != null)
          if ("number" == typeof a) this.fromNumber(a, b, c);
          else if (b == null && "string" != typeof a) this.fromString(a, 256);
          else this.fromString(a, b);
      }
      function nbi() {
        return new BigInteger(null);
      }
      function am1(i, x, w, j, c, n) {
        while (--n >= 0) {
          var v = x * this[i++] + w[j] + c;
          c = Math.floor(v / 67108864);
          w[j++] = v & 67108863;
        }
        return c;
      }
      function am2(i, x, w, j, c, n) {
        var xl = x & 32767, xh = x >> 15;
        while (--n >= 0) {
          var l = this[i] & 32767;
          var h = this[i++] >> 15;
          var m = xh * l + h * xl;
          l = xl * l + ((m & 32767) << 15) + w[j] + (c & 1073741823);
          c = (l >>> 30) + (m >>> 15) + xh * h + (c >>> 30);
          w[j++] = l & 1073741823;
        }
        return c;
      }
      function am3(i, x, w, j, c, n) {
        var xl = x & 16383, xh = x >> 14;
        while (--n >= 0) {
          var l = this[i] & 16383;
          var h = this[i++] >> 14;
          var m = xh * l + h * xl;
          l = xl * l + ((m & 16383) << 14) + w[j] + c;
          c = (l >> 28) + (m >> 14) + xh * h;
          w[j++] = l & 268435455;
        }
        return c;
      }
      var inBrowser = typeof navigator !== "undefined";
      if (inBrowser && j_lm && navigator.appName == "Microsoft Internet Explorer") {
        BigInteger.prototype.am = am2;
        dbits = 30;
      } else if (inBrowser && j_lm && navigator.appName != "Netscape") {
        BigInteger.prototype.am = am1;
        dbits = 26;
      } else {
        BigInteger.prototype.am = am3;
        dbits = 28;
      }
      BigInteger.prototype.DB = dbits;
      BigInteger.prototype.DM = (1 << dbits) - 1;
      BigInteger.prototype.DV = 1 << dbits;
      var BI_FP = 52;
      BigInteger.prototype.FV = Math.pow(2, BI_FP);
      BigInteger.prototype.F1 = BI_FP - dbits;
      BigInteger.prototype.F2 = 2 * dbits - BI_FP;
      var BI_RM = "0123456789abcdefghijklmnopqrstuvwxyz";
      var BI_RC = new Array();
      var rr, vv;
      rr = "0".charCodeAt(0);
      for (vv = 0; vv <= 9; ++vv) BI_RC[rr++] = vv;
      rr = "a".charCodeAt(0);
      for (vv = 10; vv < 36; ++vv) BI_RC[rr++] = vv;
      rr = "A".charCodeAt(0);
      for (vv = 10; vv < 36; ++vv) BI_RC[rr++] = vv;
      function int2char(n) {
        return BI_RM.charAt(n);
      }
      function intAt(s, i) {
        var c = BI_RC[s.charCodeAt(i)];
        return c == null ? -1 : c;
      }
      function bnpCopyTo(r) {
        for (var i = this.t - 1; i >= 0; --i) r[i] = this[i];
        r.t = this.t;
        r.s = this.s;
      }
      function bnpFromInt(x) {
        this.t = 1;
        this.s = x < 0 ? -1 : 0;
        if (x > 0) this[0] = x;
        else if (x < -1) this[0] = x + this.DV;
        else this.t = 0;
      }
      function nbv(i) {
        var r = nbi();
        r.fromInt(i);
        return r;
      }
      function bnpFromString(s, b) {
        var k;
        if (b == 16) k = 4;
        else if (b == 8) k = 3;
        else if (b == 256) k = 8;
        else if (b == 2) k = 1;
        else if (b == 32) k = 5;
        else if (b == 4) k = 2;
        else {
          this.fromRadix(s, b);
          return;
        }
        this.t = 0;
        this.s = 0;
        var i = s.length, mi = false, sh = 0;
        while (--i >= 0) {
          var x = k == 8 ? s[i] & 255 : intAt(s, i);
          if (x < 0) {
            if (s.charAt(i) == "-") mi = true;
            continue;
          }
          mi = false;
          if (sh == 0)
            this[this.t++] = x;
          else if (sh + k > this.DB) {
            this[this.t - 1] |= (x & (1 << this.DB - sh) - 1) << sh;
            this[this.t++] = x >> this.DB - sh;
          } else
            this[this.t - 1] |= x << sh;
          sh += k;
          if (sh >= this.DB) sh -= this.DB;
        }
        if (k == 8 && (s[0] & 128) != 0) {
          this.s = -1;
          if (sh > 0) this[this.t - 1] |= (1 << this.DB - sh) - 1 << sh;
        }
        this.clamp();
        if (mi) BigInteger.ZERO.subTo(this, this);
      }
      function bnpClamp() {
        var c = this.s & this.DM;
        while (this.t > 0 && this[this.t - 1] == c) --this.t;
      }
      function bnToString(b) {
        if (this.s < 0) return "-" + this.negate().toString(b);
        var k;
        if (b == 16) k = 4;
        else if (b == 8) k = 3;
        else if (b == 2) k = 1;
        else if (b == 32) k = 5;
        else if (b == 4) k = 2;
        else return this.toRadix(b);
        var km = (1 << k) - 1, d, m = false, r = "", i = this.t;
        var p = this.DB - i * this.DB % k;
        if (i-- > 0) {
          if (p < this.DB && (d = this[i] >> p) > 0) {
            m = true;
            r = int2char(d);
          }
          while (i >= 0) {
            if (p < k) {
              d = (this[i] & (1 << p) - 1) << k - p;
              d |= this[--i] >> (p += this.DB - k);
            } else {
              d = this[i] >> (p -= k) & km;
              if (p <= 0) {
                p += this.DB;
                --i;
              }
            }
            if (d > 0) m = true;
            if (m) r += int2char(d);
          }
        }
        return m ? r : "0";
      }
      function bnNegate() {
        var r = nbi();
        BigInteger.ZERO.subTo(this, r);
        return r;
      }
      function bnAbs() {
        return this.s < 0 ? this.negate() : this;
      }
      function bnCompareTo(a) {
        var r = this.s - a.s;
        if (r != 0) return r;
        var i = this.t;
        r = i - a.t;
        if (r != 0) return this.s < 0 ? -r : r;
        while (--i >= 0) if ((r = this[i] - a[i]) != 0) return r;
        return 0;
      }
      function nbits(x) {
        var r = 1, t2;
        if ((t2 = x >>> 16) != 0) {
          x = t2;
          r += 16;
        }
        if ((t2 = x >> 8) != 0) {
          x = t2;
          r += 8;
        }
        if ((t2 = x >> 4) != 0) {
          x = t2;
          r += 4;
        }
        if ((t2 = x >> 2) != 0) {
          x = t2;
          r += 2;
        }
        if ((t2 = x >> 1) != 0) {
          x = t2;
          r += 1;
        }
        return r;
      }
      function bnBitLength() {
        if (this.t <= 0) return 0;
        return this.DB * (this.t - 1) + nbits(this[this.t - 1] ^ this.s & this.DM);
      }
      function bnpDLShiftTo(n, r) {
        var i;
        for (i = this.t - 1; i >= 0; --i) r[i + n] = this[i];
        for (i = n - 1; i >= 0; --i) r[i] = 0;
        r.t = this.t + n;
        r.s = this.s;
      }
      function bnpDRShiftTo(n, r) {
        for (var i = n; i < this.t; ++i) r[i - n] = this[i];
        r.t = Math.max(this.t - n, 0);
        r.s = this.s;
      }
      function bnpLShiftTo(n, r) {
        var bs = n % this.DB;
        var cbs = this.DB - bs;
        var bm = (1 << cbs) - 1;
        var ds = Math.floor(n / this.DB), c = this.s << bs & this.DM, i;
        for (i = this.t - 1; i >= 0; --i) {
          r[i + ds + 1] = this[i] >> cbs | c;
          c = (this[i] & bm) << bs;
        }
        for (i = ds - 1; i >= 0; --i) r[i] = 0;
        r[ds] = c;
        r.t = this.t + ds + 1;
        r.s = this.s;
        r.clamp();
      }
      function bnpRShiftTo(n, r) {
        r.s = this.s;
        var ds = Math.floor(n / this.DB);
        if (ds >= this.t) {
          r.t = 0;
          return;
        }
        var bs = n % this.DB;
        var cbs = this.DB - bs;
        var bm = (1 << bs) - 1;
        r[0] = this[ds] >> bs;
        for (var i = ds + 1; i < this.t; ++i) {
          r[i - ds - 1] |= (this[i] & bm) << cbs;
          r[i - ds] = this[i] >> bs;
        }
        if (bs > 0) r[this.t - ds - 1] |= (this.s & bm) << cbs;
        r.t = this.t - ds;
        r.clamp();
      }
      function bnpSubTo(a, r) {
        var i = 0, c = 0, m = Math.min(a.t, this.t);
        while (i < m) {
          c += this[i] - a[i];
          r[i++] = c & this.DM;
          c >>= this.DB;
        }
        if (a.t < this.t) {
          c -= a.s;
          while (i < this.t) {
            c += this[i];
            r[i++] = c & this.DM;
            c >>= this.DB;
          }
          c += this.s;
        } else {
          c += this.s;
          while (i < a.t) {
            c -= a[i];
            r[i++] = c & this.DM;
            c >>= this.DB;
          }
          c -= a.s;
        }
        r.s = c < 0 ? -1 : 0;
        if (c < -1) r[i++] = this.DV + c;
        else if (c > 0) r[i++] = c;
        r.t = i;
        r.clamp();
      }
      function bnpMultiplyTo(a, r) {
        var x = this.abs(), y = a.abs();
        var i = x.t;
        r.t = i + y.t;
        while (--i >= 0) r[i] = 0;
        for (i = 0; i < y.t; ++i) r[i + x.t] = x.am(0, y[i], r, i, 0, x.t);
        r.s = 0;
        r.clamp();
        if (this.s != a.s) BigInteger.ZERO.subTo(r, r);
      }
      function bnpSquareTo(r) {
        var x = this.abs();
        var i = r.t = 2 * x.t;
        while (--i >= 0) r[i] = 0;
        for (i = 0; i < x.t - 1; ++i) {
          var c = x.am(i, x[i], r, 2 * i, 0, 1);
          if ((r[i + x.t] += x.am(i + 1, 2 * x[i], r, 2 * i + 1, c, x.t - i - 1)) >= x.DV) {
            r[i + x.t] -= x.DV;
            r[i + x.t + 1] = 1;
          }
        }
        if (r.t > 0) r[r.t - 1] += x.am(i, x[i], r, 2 * i, 0, 1);
        r.s = 0;
        r.clamp();
      }
      function bnpDivRemTo(m, q, r) {
        var pm = m.abs();
        if (pm.t <= 0) return;
        var pt = this.abs();
        if (pt.t < pm.t) {
          if (q != null) q.fromInt(0);
          if (r != null) this.copyTo(r);
          return;
        }
        if (r == null) r = nbi();
        var y = nbi(), ts = this.s, ms = m.s;
        var nsh = this.DB - nbits(pm[pm.t - 1]);
        if (nsh > 0) {
          pm.lShiftTo(nsh, y);
          pt.lShiftTo(nsh, r);
        } else {
          pm.copyTo(y);
          pt.copyTo(r);
        }
        var ys = y.t;
        var y0 = y[ys - 1];
        if (y0 == 0) return;
        var yt = y0 * (1 << this.F1) + (ys > 1 ? y[ys - 2] >> this.F2 : 0);
        var d1 = this.FV / yt, d2 = (1 << this.F1) / yt, e = 1 << this.F2;
        var i = r.t, j = i - ys, t2 = q == null ? nbi() : q;
        y.dlShiftTo(j, t2);
        if (r.compareTo(t2) >= 0) {
          r[r.t++] = 1;
          r.subTo(t2, r);
        }
        BigInteger.ONE.dlShiftTo(ys, t2);
        t2.subTo(y, y);
        while (y.t < ys) y[y.t++] = 0;
        while (--j >= 0) {
          var qd = r[--i] == y0 ? this.DM : Math.floor(r[i] * d1 + (r[i - 1] + e) * d2);
          if ((r[i] += y.am(0, qd, r, j, 0, ys)) < qd) {
            y.dlShiftTo(j, t2);
            r.subTo(t2, r);
            while (r[i] < --qd) r.subTo(t2, r);
          }
        }
        if (q != null) {
          r.drShiftTo(ys, q);
          if (ts != ms) BigInteger.ZERO.subTo(q, q);
        }
        r.t = ys;
        r.clamp();
        if (nsh > 0) r.rShiftTo(nsh, r);
        if (ts < 0) BigInteger.ZERO.subTo(r, r);
      }
      function bnMod(a) {
        var r = nbi();
        this.abs().divRemTo(a, null, r);
        if (this.s < 0 && r.compareTo(BigInteger.ZERO) > 0) a.subTo(r, r);
        return r;
      }
      function Classic(m) {
        this.m = m;
      }
      function cConvert(x) {
        if (x.s < 0 || x.compareTo(this.m) >= 0) return x.mod(this.m);
        else return x;
      }
      function cRevert(x) {
        return x;
      }
      function cReduce(x) {
        x.divRemTo(this.m, null, x);
      }
      function cMulTo(x, y, r) {
        x.multiplyTo(y, r);
        this.reduce(r);
      }
      function cSqrTo(x, r) {
        x.squareTo(r);
        this.reduce(r);
      }
      Classic.prototype.convert = cConvert;
      Classic.prototype.revert = cRevert;
      Classic.prototype.reduce = cReduce;
      Classic.prototype.mulTo = cMulTo;
      Classic.prototype.sqrTo = cSqrTo;
      function bnpInvDigit() {
        if (this.t < 1) return 0;
        var x = this[0];
        if ((x & 1) == 0) return 0;
        var y = x & 3;
        y = y * (2 - (x & 15) * y) & 15;
        y = y * (2 - (x & 255) * y) & 255;
        y = y * (2 - ((x & 65535) * y & 65535)) & 65535;
        y = y * (2 - x * y % this.DV) % this.DV;
        return y > 0 ? this.DV - y : -y;
      }
      function Montgomery(m) {
        this.m = m;
        this.mp = m.invDigit();
        this.mpl = this.mp & 32767;
        this.mph = this.mp >> 15;
        this.um = (1 << m.DB - 15) - 1;
        this.mt2 = 2 * m.t;
      }
      function montConvert(x) {
        var r = nbi();
        x.abs().dlShiftTo(this.m.t, r);
        r.divRemTo(this.m, null, r);
        if (x.s < 0 && r.compareTo(BigInteger.ZERO) > 0) this.m.subTo(r, r);
        return r;
      }
      function montRevert(x) {
        var r = nbi();
        x.copyTo(r);
        this.reduce(r);
        return r;
      }
      function montReduce(x) {
        while (x.t <= this.mt2)
          x[x.t++] = 0;
        for (var i = 0; i < this.m.t; ++i) {
          var j = x[i] & 32767;
          var u0 = j * this.mpl + ((j * this.mph + (x[i] >> 15) * this.mpl & this.um) << 15) & x.DM;
          j = i + this.m.t;
          x[j] += this.m.am(0, u0, x, i, 0, this.m.t);
          while (x[j] >= x.DV) {
            x[j] -= x.DV;
            x[++j]++;
          }
        }
        x.clamp();
        x.drShiftTo(this.m.t, x);
        if (x.compareTo(this.m) >= 0) x.subTo(this.m, x);
      }
      function montSqrTo(x, r) {
        x.squareTo(r);
        this.reduce(r);
      }
      function montMulTo(x, y, r) {
        x.multiplyTo(y, r);
        this.reduce(r);
      }
      Montgomery.prototype.convert = montConvert;
      Montgomery.prototype.revert = montRevert;
      Montgomery.prototype.reduce = montReduce;
      Montgomery.prototype.mulTo = montMulTo;
      Montgomery.prototype.sqrTo = montSqrTo;
      function bnpIsEven() {
        return (this.t > 0 ? this[0] & 1 : this.s) == 0;
      }
      function bnpExp(e, z2) {
        if (e > 4294967295 || e < 1) return BigInteger.ONE;
        var r = nbi(), r2 = nbi(), g = z2.convert(this), i = nbits(e) - 1;
        g.copyTo(r);
        while (--i >= 0) {
          z2.sqrTo(r, r2);
          if ((e & 1 << i) > 0) z2.mulTo(r2, g, r);
          else {
            var t2 = r;
            r = r2;
            r2 = t2;
          }
        }
        return z2.revert(r);
      }
      function bnModPowInt(e, m) {
        var z2;
        if (e < 256 || m.isEven()) z2 = new Classic(m);
        else z2 = new Montgomery(m);
        return this.exp(e, z2);
      }
      BigInteger.prototype.copyTo = bnpCopyTo;
      BigInteger.prototype.fromInt = bnpFromInt;
      BigInteger.prototype.fromString = bnpFromString;
      BigInteger.prototype.clamp = bnpClamp;
      BigInteger.prototype.dlShiftTo = bnpDLShiftTo;
      BigInteger.prototype.drShiftTo = bnpDRShiftTo;
      BigInteger.prototype.lShiftTo = bnpLShiftTo;
      BigInteger.prototype.rShiftTo = bnpRShiftTo;
      BigInteger.prototype.subTo = bnpSubTo;
      BigInteger.prototype.multiplyTo = bnpMultiplyTo;
      BigInteger.prototype.squareTo = bnpSquareTo;
      BigInteger.prototype.divRemTo = bnpDivRemTo;
      BigInteger.prototype.invDigit = bnpInvDigit;
      BigInteger.prototype.isEven = bnpIsEven;
      BigInteger.prototype.exp = bnpExp;
      BigInteger.prototype.toString = bnToString;
      BigInteger.prototype.negate = bnNegate;
      BigInteger.prototype.abs = bnAbs;
      BigInteger.prototype.compareTo = bnCompareTo;
      BigInteger.prototype.bitLength = bnBitLength;
      BigInteger.prototype.mod = bnMod;
      BigInteger.prototype.modPowInt = bnModPowInt;
      BigInteger.ZERO = nbv(0);
      BigInteger.ONE = nbv(1);
      function bnClone() {
        var r = nbi();
        this.copyTo(r);
        return r;
      }
      function bnIntValue() {
        if (this.s < 0) {
          if (this.t == 1) return this[0] - this.DV;
          else if (this.t == 0) return -1;
        } else if (this.t == 1) return this[0];
        else if (this.t == 0) return 0;
        return (this[1] & (1 << 32 - this.DB) - 1) << this.DB | this[0];
      }
      function bnByteValue() {
        return this.t == 0 ? this.s : this[0] << 24 >> 24;
      }
      function bnShortValue() {
        return this.t == 0 ? this.s : this[0] << 16 >> 16;
      }
      function bnpChunkSize(r) {
        return Math.floor(Math.LN2 * this.DB / Math.log(r));
      }
      function bnSigNum() {
        if (this.s < 0) return -1;
        else if (this.t <= 0 || this.t == 1 && this[0] <= 0) return 0;
        else return 1;
      }
      function bnpToRadix(b) {
        if (b == null) b = 10;
        if (this.signum() == 0 || b < 2 || b > 36) return "0";
        var cs = this.chunkSize(b);
        var a = Math.pow(b, cs);
        var d = nbv(a), y = nbi(), z2 = nbi(), r = "";
        this.divRemTo(d, y, z2);
        while (y.signum() > 0) {
          r = (a + z2.intValue()).toString(b).substr(1) + r;
          y.divRemTo(d, y, z2);
        }
        return z2.intValue().toString(b) + r;
      }
      function bnpFromRadix(s, b) {
        this.fromInt(0);
        if (b == null) b = 10;
        var cs = this.chunkSize(b);
        var d = Math.pow(b, cs), mi = false, j = 0, w = 0;
        for (var i = 0; i < s.length; ++i) {
          var x = intAt(s, i);
          if (x < 0) {
            if (s.charAt(i) == "-" && this.signum() == 0) mi = true;
            continue;
          }
          w = b * w + x;
          if (++j >= cs) {
            this.dMultiply(d);
            this.dAddOffset(w, 0);
            j = 0;
            w = 0;
          }
        }
        if (j > 0) {
          this.dMultiply(Math.pow(b, j));
          this.dAddOffset(w, 0);
        }
        if (mi) BigInteger.ZERO.subTo(this, this);
      }
      function bnpFromNumber(a, b, c) {
        if ("number" == typeof b) {
          if (a < 2) this.fromInt(1);
          else {
            this.fromNumber(a, c);
            if (!this.testBit(a - 1))
              this.bitwiseTo(BigInteger.ONE.shiftLeft(a - 1), op_or, this);
            if (this.isEven()) this.dAddOffset(1, 0);
            while (!this.isProbablePrime(b)) {
              this.dAddOffset(2, 0);
              if (this.bitLength() > a) this.subTo(BigInteger.ONE.shiftLeft(a - 1), this);
            }
          }
        } else {
          var x = new Array(), t2 = a & 7;
          x.length = (a >> 3) + 1;
          b.nextBytes(x);
          if (t2 > 0) x[0] &= (1 << t2) - 1;
          else x[0] = 0;
          this.fromString(x, 256);
        }
      }
      function bnToByteArray() {
        var i = this.t, r = new Array();
        r[0] = this.s;
        var p = this.DB - i * this.DB % 8, d, k = 0;
        if (i-- > 0) {
          if (p < this.DB && (d = this[i] >> p) != (this.s & this.DM) >> p)
            r[k++] = d | this.s << this.DB - p;
          while (i >= 0) {
            if (p < 8) {
              d = (this[i] & (1 << p) - 1) << 8 - p;
              d |= this[--i] >> (p += this.DB - 8);
            } else {
              d = this[i] >> (p -= 8) & 255;
              if (p <= 0) {
                p += this.DB;
                --i;
              }
            }
            if ((d & 128) != 0) d |= -256;
            if (k == 0 && (this.s & 128) != (d & 128)) ++k;
            if (k > 0 || d != this.s) r[k++] = d;
          }
        }
        return r;
      }
      function bnEquals(a) {
        return this.compareTo(a) == 0;
      }
      function bnMin(a) {
        return this.compareTo(a) < 0 ? this : a;
      }
      function bnMax(a) {
        return this.compareTo(a) > 0 ? this : a;
      }
      function bnpBitwiseTo(a, op, r) {
        var i, f, m = Math.min(a.t, this.t);
        for (i = 0; i < m; ++i) r[i] = op(this[i], a[i]);
        if (a.t < this.t) {
          f = a.s & this.DM;
          for (i = m; i < this.t; ++i) r[i] = op(this[i], f);
          r.t = this.t;
        } else {
          f = this.s & this.DM;
          for (i = m; i < a.t; ++i) r[i] = op(f, a[i]);
          r.t = a.t;
        }
        r.s = op(this.s, a.s);
        r.clamp();
      }
      function op_and(x, y) {
        return x & y;
      }
      function bnAnd(a) {
        var r = nbi();
        this.bitwiseTo(a, op_and, r);
        return r;
      }
      function op_or(x, y) {
        return x | y;
      }
      function bnOr(a) {
        var r = nbi();
        this.bitwiseTo(a, op_or, r);
        return r;
      }
      function op_xor(x, y) {
        return x ^ y;
      }
      function bnXor(a) {
        var r = nbi();
        this.bitwiseTo(a, op_xor, r);
        return r;
      }
      function op_andnot(x, y) {
        return x & ~y;
      }
      function bnAndNot(a) {
        var r = nbi();
        this.bitwiseTo(a, op_andnot, r);
        return r;
      }
      function bnNot() {
        var r = nbi();
        for (var i = 0; i < this.t; ++i) r[i] = this.DM & ~this[i];
        r.t = this.t;
        r.s = ~this.s;
        return r;
      }
      function bnShiftLeft(n) {
        var r = nbi();
        if (n < 0) this.rShiftTo(-n, r);
        else this.lShiftTo(n, r);
        return r;
      }
      function bnShiftRight(n) {
        var r = nbi();
        if (n < 0) this.lShiftTo(-n, r);
        else this.rShiftTo(n, r);
        return r;
      }
      function lbit(x) {
        if (x == 0) return -1;
        var r = 0;
        if ((x & 65535) == 0) {
          x >>= 16;
          r += 16;
        }
        if ((x & 255) == 0) {
          x >>= 8;
          r += 8;
        }
        if ((x & 15) == 0) {
          x >>= 4;
          r += 4;
        }
        if ((x & 3) == 0) {
          x >>= 2;
          r += 2;
        }
        if ((x & 1) == 0) ++r;
        return r;
      }
      function bnGetLowestSetBit() {
        for (var i = 0; i < this.t; ++i)
          if (this[i] != 0) return i * this.DB + lbit(this[i]);
        if (this.s < 0) return this.t * this.DB;
        return -1;
      }
      function cbit(x) {
        var r = 0;
        while (x != 0) {
          x &= x - 1;
          ++r;
        }
        return r;
      }
      function bnBitCount() {
        var r = 0, x = this.s & this.DM;
        for (var i = 0; i < this.t; ++i) r += cbit(this[i] ^ x);
        return r;
      }
      function bnTestBit(n) {
        var j = Math.floor(n / this.DB);
        if (j >= this.t) return this.s != 0;
        return (this[j] & 1 << n % this.DB) != 0;
      }
      function bnpChangeBit(n, op) {
        var r = BigInteger.ONE.shiftLeft(n);
        this.bitwiseTo(r, op, r);
        return r;
      }
      function bnSetBit(n) {
        return this.changeBit(n, op_or);
      }
      function bnClearBit(n) {
        return this.changeBit(n, op_andnot);
      }
      function bnFlipBit(n) {
        return this.changeBit(n, op_xor);
      }
      function bnpAddTo(a, r) {
        var i = 0, c = 0, m = Math.min(a.t, this.t);
        while (i < m) {
          c += this[i] + a[i];
          r[i++] = c & this.DM;
          c >>= this.DB;
        }
        if (a.t < this.t) {
          c += a.s;
          while (i < this.t) {
            c += this[i];
            r[i++] = c & this.DM;
            c >>= this.DB;
          }
          c += this.s;
        } else {
          c += this.s;
          while (i < a.t) {
            c += a[i];
            r[i++] = c & this.DM;
            c >>= this.DB;
          }
          c += a.s;
        }
        r.s = c < 0 ? -1 : 0;
        if (c > 0) r[i++] = c;
        else if (c < -1) r[i++] = this.DV + c;
        r.t = i;
        r.clamp();
      }
      function bnAdd(a) {
        var r = nbi();
        this.addTo(a, r);
        return r;
      }
      function bnSubtract(a) {
        var r = nbi();
        this.subTo(a, r);
        return r;
      }
      function bnMultiply(a) {
        var r = nbi();
        this.multiplyTo(a, r);
        return r;
      }
      function bnSquare() {
        var r = nbi();
        this.squareTo(r);
        return r;
      }
      function bnDivide(a) {
        var r = nbi();
        this.divRemTo(a, r, null);
        return r;
      }
      function bnRemainder(a) {
        var r = nbi();
        this.divRemTo(a, null, r);
        return r;
      }
      function bnDivideAndRemainder(a) {
        var q = nbi(), r = nbi();
        this.divRemTo(a, q, r);
        return new Array(q, r);
      }
      function bnpDMultiply(n) {
        this[this.t] = this.am(0, n - 1, this, 0, 0, this.t);
        ++this.t;
        this.clamp();
      }
      function bnpDAddOffset(n, w) {
        if (n == 0) return;
        while (this.t <= w) this[this.t++] = 0;
        this[w] += n;
        while (this[w] >= this.DV) {
          this[w] -= this.DV;
          if (++w >= this.t) this[this.t++] = 0;
          ++this[w];
        }
      }
      function NullExp() {
      }
      function nNop(x) {
        return x;
      }
      function nMulTo(x, y, r) {
        x.multiplyTo(y, r);
      }
      function nSqrTo(x, r) {
        x.squareTo(r);
      }
      NullExp.prototype.convert = nNop;
      NullExp.prototype.revert = nNop;
      NullExp.prototype.mulTo = nMulTo;
      NullExp.prototype.sqrTo = nSqrTo;
      function bnPow(e) {
        return this.exp(e, new NullExp());
      }
      function bnpMultiplyLowerTo(a, n, r) {
        var i = Math.min(this.t + a.t, n);
        r.s = 0;
        r.t = i;
        while (i > 0) r[--i] = 0;
        var j;
        for (j = r.t - this.t; i < j; ++i) r[i + this.t] = this.am(0, a[i], r, i, 0, this.t);
        for (j = Math.min(a.t, n); i < j; ++i) this.am(0, a[i], r, i, 0, n - i);
        r.clamp();
      }
      function bnpMultiplyUpperTo(a, n, r) {
        --n;
        var i = r.t = this.t + a.t - n;
        r.s = 0;
        while (--i >= 0) r[i] = 0;
        for (i = Math.max(n - this.t, 0); i < a.t; ++i)
          r[this.t + i - n] = this.am(n - i, a[i], r, 0, 0, this.t + i - n);
        r.clamp();
        r.drShiftTo(1, r);
      }
      function Barrett(m) {
        this.r2 = nbi();
        this.q3 = nbi();
        BigInteger.ONE.dlShiftTo(2 * m.t, this.r2);
        this.mu = this.r2.divide(m);
        this.m = m;
      }
      function barrettConvert(x) {
        if (x.s < 0 || x.t > 2 * this.m.t) return x.mod(this.m);
        else if (x.compareTo(this.m) < 0) return x;
        else {
          var r = nbi();
          x.copyTo(r);
          this.reduce(r);
          return r;
        }
      }
      function barrettRevert(x) {
        return x;
      }
      function barrettReduce(x) {
        x.drShiftTo(this.m.t - 1, this.r2);
        if (x.t > this.m.t + 1) {
          x.t = this.m.t + 1;
          x.clamp();
        }
        this.mu.multiplyUpperTo(this.r2, this.m.t + 1, this.q3);
        this.m.multiplyLowerTo(this.q3, this.m.t + 1, this.r2);
        while (x.compareTo(this.r2) < 0) x.dAddOffset(1, this.m.t + 1);
        x.subTo(this.r2, x);
        while (x.compareTo(this.m) >= 0) x.subTo(this.m, x);
      }
      function barrettSqrTo(x, r) {
        x.squareTo(r);
        this.reduce(r);
      }
      function barrettMulTo(x, y, r) {
        x.multiplyTo(y, r);
        this.reduce(r);
      }
      Barrett.prototype.convert = barrettConvert;
      Barrett.prototype.revert = barrettRevert;
      Barrett.prototype.reduce = barrettReduce;
      Barrett.prototype.mulTo = barrettMulTo;
      Barrett.prototype.sqrTo = barrettSqrTo;
      function bnModPow(e, m) {
        var i = e.bitLength(), k, r = nbv(1), z2;
        if (i <= 0) return r;
        else if (i < 18) k = 1;
        else if (i < 48) k = 3;
        else if (i < 144) k = 4;
        else if (i < 768) k = 5;
        else k = 6;
        if (i < 8)
          z2 = new Classic(m);
        else if (m.isEven())
          z2 = new Barrett(m);
        else
          z2 = new Montgomery(m);
        var g = new Array(), n = 3, k1 = k - 1, km = (1 << k) - 1;
        g[1] = z2.convert(this);
        if (k > 1) {
          var g2 = nbi();
          z2.sqrTo(g[1], g2);
          while (n <= km) {
            g[n] = nbi();
            z2.mulTo(g2, g[n - 2], g[n]);
            n += 2;
          }
        }
        var j = e.t - 1, w, is1 = true, r2 = nbi(), t2;
        i = nbits(e[j]) - 1;
        while (j >= 0) {
          if (i >= k1) w = e[j] >> i - k1 & km;
          else {
            w = (e[j] & (1 << i + 1) - 1) << k1 - i;
            if (j > 0) w |= e[j - 1] >> this.DB + i - k1;
          }
          n = k;
          while ((w & 1) == 0) {
            w >>= 1;
            --n;
          }
          if ((i -= n) < 0) {
            i += this.DB;
            --j;
          }
          if (is1) {
            g[w].copyTo(r);
            is1 = false;
          } else {
            while (n > 1) {
              z2.sqrTo(r, r2);
              z2.sqrTo(r2, r);
              n -= 2;
            }
            if (n > 0) z2.sqrTo(r, r2);
            else {
              t2 = r;
              r = r2;
              r2 = t2;
            }
            z2.mulTo(r2, g[w], r);
          }
          while (j >= 0 && (e[j] & 1 << i) == 0) {
            z2.sqrTo(r, r2);
            t2 = r;
            r = r2;
            r2 = t2;
            if (--i < 0) {
              i = this.DB - 1;
              --j;
            }
          }
        }
        return z2.revert(r);
      }
      function bnGCD(a) {
        var x = this.s < 0 ? this.negate() : this.clone();
        var y = a.s < 0 ? a.negate() : a.clone();
        if (x.compareTo(y) < 0) {
          var t2 = x;
          x = y;
          y = t2;
        }
        var i = x.getLowestSetBit(), g = y.getLowestSetBit();
        if (g < 0) return x;
        if (i < g) g = i;
        if (g > 0) {
          x.rShiftTo(g, x);
          y.rShiftTo(g, y);
        }
        while (x.signum() > 0) {
          if ((i = x.getLowestSetBit()) > 0) x.rShiftTo(i, x);
          if ((i = y.getLowestSetBit()) > 0) y.rShiftTo(i, y);
          if (x.compareTo(y) >= 0) {
            x.subTo(y, x);
            x.rShiftTo(1, x);
          } else {
            y.subTo(x, y);
            y.rShiftTo(1, y);
          }
        }
        if (g > 0) y.lShiftTo(g, y);
        return y;
      }
      function bnpModInt(n) {
        if (n <= 0) return 0;
        var d = this.DV % n, r = this.s < 0 ? n - 1 : 0;
        if (this.t > 0)
          if (d == 0) r = this[0] % n;
          else for (var i = this.t - 1; i >= 0; --i) r = (d * r + this[i]) % n;
        return r;
      }
      function bnModInverse(m) {
        var ac = m.isEven();
        if (this.isEven() && ac || m.signum() == 0) return BigInteger.ZERO;
        var u = m.clone(), v = this.clone();
        var a = nbv(1), b = nbv(0), c = nbv(0), d = nbv(1);
        while (u.signum() != 0) {
          while (u.isEven()) {
            u.rShiftTo(1, u);
            if (ac) {
              if (!a.isEven() || !b.isEven()) {
                a.addTo(this, a);
                b.subTo(m, b);
              }
              a.rShiftTo(1, a);
            } else if (!b.isEven()) b.subTo(m, b);
            b.rShiftTo(1, b);
          }
          while (v.isEven()) {
            v.rShiftTo(1, v);
            if (ac) {
              if (!c.isEven() || !d.isEven()) {
                c.addTo(this, c);
                d.subTo(m, d);
              }
              c.rShiftTo(1, c);
            } else if (!d.isEven()) d.subTo(m, d);
            d.rShiftTo(1, d);
          }
          if (u.compareTo(v) >= 0) {
            u.subTo(v, u);
            if (ac) a.subTo(c, a);
            b.subTo(d, b);
          } else {
            v.subTo(u, v);
            if (ac) c.subTo(a, c);
            d.subTo(b, d);
          }
        }
        if (v.compareTo(BigInteger.ONE) != 0) return BigInteger.ZERO;
        if (d.compareTo(m) >= 0) return d.subtract(m);
        if (d.signum() < 0) d.addTo(m, d);
        else return d;
        if (d.signum() < 0) return d.add(m);
        else return d;
      }
      var lowprimes = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131, 137, 139, 149, 151, 157, 163, 167, 173, 179, 181, 191, 193, 197, 199, 211, 223, 227, 229, 233, 239, 241, 251, 257, 263, 269, 271, 277, 281, 283, 293, 307, 311, 313, 317, 331, 337, 347, 349, 353, 359, 367, 373, 379, 383, 389, 397, 401, 409, 419, 421, 431, 433, 439, 443, 449, 457, 461, 463, 467, 479, 487, 491, 499, 503, 509, 521, 523, 541, 547, 557, 563, 569, 571, 577, 587, 593, 599, 601, 607, 613, 617, 619, 631, 641, 643, 647, 653, 659, 661, 673, 677, 683, 691, 701, 709, 719, 727, 733, 739, 743, 751, 757, 761, 769, 773, 787, 797, 809, 811, 821, 823, 827, 829, 839, 853, 857, 859, 863, 877, 881, 883, 887, 907, 911, 919, 929, 937, 941, 947, 953, 967, 971, 977, 983, 991, 997];
      var lplim = (1 << 26) / lowprimes[lowprimes.length - 1];
      function bnIsProbablePrime(t2) {
        var i, x = this.abs();
        if (x.t == 1 && x[0] <= lowprimes[lowprimes.length - 1]) {
          for (i = 0; i < lowprimes.length; ++i)
            if (x[0] == lowprimes[i]) return true;
          return false;
        }
        if (x.isEven()) return false;
        i = 1;
        while (i < lowprimes.length) {
          var m = lowprimes[i], j = i + 1;
          while (j < lowprimes.length && m < lplim) m *= lowprimes[j++];
          m = x.modInt(m);
          while (i < j) if (m % lowprimes[i++] == 0) return false;
        }
        return x.millerRabin(t2);
      }
      function bnpMillerRabin(t2) {
        var n1 = this.subtract(BigInteger.ONE);
        var k = n1.getLowestSetBit();
        if (k <= 0) return false;
        var r = n1.shiftRight(k);
        t2 = t2 + 1 >> 1;
        if (t2 > lowprimes.length) t2 = lowprimes.length;
        var a = nbi();
        for (var i = 0; i < t2; ++i) {
          a.fromInt(lowprimes[Math.floor(Math.random() * lowprimes.length)]);
          var y = a.modPow(r, this);
          if (y.compareTo(BigInteger.ONE) != 0 && y.compareTo(n1) != 0) {
            var j = 1;
            while (j++ < k && y.compareTo(n1) != 0) {
              y = y.modPowInt(2, this);
              if (y.compareTo(BigInteger.ONE) == 0) return false;
            }
            if (y.compareTo(n1) != 0) return false;
          }
        }
        return true;
      }
      BigInteger.prototype.chunkSize = bnpChunkSize;
      BigInteger.prototype.toRadix = bnpToRadix;
      BigInteger.prototype.fromRadix = bnpFromRadix;
      BigInteger.prototype.fromNumber = bnpFromNumber;
      BigInteger.prototype.bitwiseTo = bnpBitwiseTo;
      BigInteger.prototype.changeBit = bnpChangeBit;
      BigInteger.prototype.addTo = bnpAddTo;
      BigInteger.prototype.dMultiply = bnpDMultiply;
      BigInteger.prototype.dAddOffset = bnpDAddOffset;
      BigInteger.prototype.multiplyLowerTo = bnpMultiplyLowerTo;
      BigInteger.prototype.multiplyUpperTo = bnpMultiplyUpperTo;
      BigInteger.prototype.modInt = bnpModInt;
      BigInteger.prototype.millerRabin = bnpMillerRabin;
      BigInteger.prototype.clone = bnClone;
      BigInteger.prototype.intValue = bnIntValue;
      BigInteger.prototype.byteValue = bnByteValue;
      BigInteger.prototype.shortValue = bnShortValue;
      BigInteger.prototype.signum = bnSigNum;
      BigInteger.prototype.toByteArray = bnToByteArray;
      BigInteger.prototype.equals = bnEquals;
      BigInteger.prototype.min = bnMin;
      BigInteger.prototype.max = bnMax;
      BigInteger.prototype.and = bnAnd;
      BigInteger.prototype.or = bnOr;
      BigInteger.prototype.xor = bnXor;
      BigInteger.prototype.andNot = bnAndNot;
      BigInteger.prototype.not = bnNot;
      BigInteger.prototype.shiftLeft = bnShiftLeft;
      BigInteger.prototype.shiftRight = bnShiftRight;
      BigInteger.prototype.getLowestSetBit = bnGetLowestSetBit;
      BigInteger.prototype.bitCount = bnBitCount;
      BigInteger.prototype.testBit = bnTestBit;
      BigInteger.prototype.setBit = bnSetBit;
      BigInteger.prototype.clearBit = bnClearBit;
      BigInteger.prototype.flipBit = bnFlipBit;
      BigInteger.prototype.add = bnAdd;
      BigInteger.prototype.subtract = bnSubtract;
      BigInteger.prototype.multiply = bnMultiply;
      BigInteger.prototype.divide = bnDivide;
      BigInteger.prototype.remainder = bnRemainder;
      BigInteger.prototype.divideAndRemainder = bnDivideAndRemainder;
      BigInteger.prototype.modPow = bnModPow;
      BigInteger.prototype.modInverse = bnModInverse;
      BigInteger.prototype.pow = bnPow;
      BigInteger.prototype.gcd = bnGCD;
      BigInteger.prototype.isProbablePrime = bnIsProbablePrime;
      BigInteger.prototype.square = bnSquare;
      BigInteger.prototype.Barrett = Barrett;
      var rng_state;
      var rng_pool;
      var rng_pptr;
      function rng_seed_int(x) {
        rng_pool[rng_pptr++] ^= x & 255;
        rng_pool[rng_pptr++] ^= x >> 8 & 255;
        rng_pool[rng_pptr++] ^= x >> 16 & 255;
        rng_pool[rng_pptr++] ^= x >> 24 & 255;
        if (rng_pptr >= rng_psize) rng_pptr -= rng_psize;
      }
      function rng_seed_time() {
        rng_seed_int((/* @__PURE__ */ new Date()).getTime());
      }
      if (rng_pool == null) {
        rng_pool = new Array();
        rng_pptr = 0;
        var t;
        if (typeof window !== "undefined" && window.crypto) {
          if (window.crypto.getRandomValues) {
            var ua = new Uint8Array(32);
            window.crypto.getRandomValues(ua);
            for (t = 0; t < 32; ++t)
              rng_pool[rng_pptr++] = ua[t];
          } else if (navigator.appName == "Netscape" && navigator.appVersion < "5") {
            var z = window.crypto.random(32);
            for (t = 0; t < z.length; ++t)
              rng_pool[rng_pptr++] = z.charCodeAt(t) & 255;
          }
        }
        while (rng_pptr < rng_psize) {
          t = Math.floor(65536 * Math.random());
          rng_pool[rng_pptr++] = t >>> 8;
          rng_pool[rng_pptr++] = t & 255;
        }
        rng_pptr = 0;
        rng_seed_time();
      }
      function rng_get_byte() {
        if (rng_state == null) {
          rng_seed_time();
          rng_state = prng_newstate();
          rng_state.init(rng_pool);
          for (rng_pptr = 0; rng_pptr < rng_pool.length; ++rng_pptr)
            rng_pool[rng_pptr] = 0;
          rng_pptr = 0;
        }
        return rng_state.next();
      }
      function rng_get_bytes(ba) {
        var i;
        for (i = 0; i < ba.length; ++i) ba[i] = rng_get_byte();
      }
      function SecureRandom() {
      }
      SecureRandom.prototype.nextBytes = rng_get_bytes;
      function Arcfour() {
        this.i = 0;
        this.j = 0;
        this.S = new Array();
      }
      function ARC4init(key) {
        var i, j, t2;
        for (i = 0; i < 256; ++i)
          this.S[i] = i;
        j = 0;
        for (i = 0; i < 256; ++i) {
          j = j + this.S[i] + key[i % key.length] & 255;
          t2 = this.S[i];
          this.S[i] = this.S[j];
          this.S[j] = t2;
        }
        this.i = 0;
        this.j = 0;
      }
      function ARC4next() {
        var t2;
        this.i = this.i + 1 & 255;
        this.j = this.j + this.S[this.i] & 255;
        t2 = this.S[this.i];
        this.S[this.i] = this.S[this.j];
        this.S[this.j] = t2;
        return this.S[t2 + this.S[this.i] & 255];
      }
      Arcfour.prototype.init = ARC4init;
      Arcfour.prototype.next = ARC4next;
      function prng_newstate() {
        return new Arcfour();
      }
      var rng_psize = 256;
      if (typeof exports2 !== "undefined") {
        exports2 = module2.exports = {
          default: BigInteger,
          BigInteger,
          SecureRandom
        };
      } else {
        this.jsbn = {
          BigInteger,
          SecureRandom
        };
      }
    }).call(exports2);
  }
});

// node_modules/sm-crypto/src/sm2/asn1.js
var require_asn1 = __commonJS({
  "node_modules/sm-crypto/src/sm2/asn1.js"(exports2, module2) {
    var { BigInteger } = require_jsbn();
    function bigintToValue(bigint) {
      let h = bigint.toString(16);
      if (h[0] !== "-") {
        if (h.length % 2 === 1) h = "0" + h;
        else if (!h.match(/^[0-7]/)) h = "00" + h;
      } else {
        h = h.substr(1);
        let len = h.length;
        if (len % 2 === 1) len += 1;
        else if (!h.match(/^[0-7]/)) len += 2;
        let mask = "";
        for (let i = 0; i < len; i++) mask += "f";
        mask = new BigInteger(mask, 16);
        h = mask.xor(bigint).add(BigInteger.ONE);
        h = h.toString(16).replace(/^-/, "");
      }
      return h;
    }
    var ASN1Object = class {
      constructor() {
        this.tlv = null;
        this.t = "00";
        this.l = "00";
        this.v = "";
      }
      /**
       * 获取 der 编码比特流16进制串
       */
      getEncodedHex() {
        if (!this.tlv) {
          this.v = this.getValue();
          this.l = this.getLength();
          this.tlv = this.t + this.l + this.v;
        }
        return this.tlv;
      }
      getLength() {
        const n = this.v.length / 2;
        let nHex = n.toString(16);
        if (nHex.length % 2 === 1) nHex = "0" + nHex;
        if (n < 128) {
          return nHex;
        } else {
          const head = 128 + nHex.length / 2;
          return head.toString(16) + nHex;
        }
      }
      getValue() {
        return "";
      }
    };
    var DERInteger = class extends ASN1Object {
      constructor(bigint) {
        super();
        this.t = "02";
        if (bigint) this.v = bigintToValue(bigint);
      }
      getValue() {
        return this.v;
      }
    };
    var DERSequence = class extends ASN1Object {
      constructor(asn1Array) {
        super();
        this.t = "30";
        this.asn1Array = asn1Array;
      }
      getValue() {
        this.v = this.asn1Array.map((asn1Object) => asn1Object.getEncodedHex()).join("");
        return this.v;
      }
    };
    function getLenOfL(str, start) {
      if (+str[start + 2] < 8) return 1;
      return +str.substr(start + 2, 2) & 127 + 1;
    }
    function getL(str, start) {
      const len = getLenOfL(str, start);
      const l = str.substr(start + 2, len * 2);
      if (!l) return -1;
      const bigint = +l[0] < 8 ? new BigInteger(l, 16) : new BigInteger(l.substr(2), 16);
      return bigint.intValue();
    }
    function getStartOfV(str, start) {
      const len = getLenOfL(str, start);
      return start + (len + 1) * 2;
    }
    module2.exports = {
      /**
       * ASN.1 der 编码，针对 sm2 签名
       */
      encodeDer(r, s) {
        const derR = new DERInteger(r);
        const derS = new DERInteger(s);
        const derSeq = new DERSequence([derR, derS]);
        return derSeq.getEncodedHex();
      },
      /**
       * 解析 ASN.1 der，针对 sm2 验签
       */
      decodeDer(input) {
        const start = getStartOfV(input, 0);
        const vIndexR = getStartOfV(input, start);
        const lR = getL(input, start);
        const vR = input.substr(vIndexR, lR * 2);
        const nextStart = vIndexR + vR.length;
        const vIndexS = getStartOfV(input, nextStart);
        const lS = getL(input, nextStart);
        const vS = input.substr(vIndexS, lS * 2);
        const r = new BigInteger(vR, 16);
        const s = new BigInteger(vS, 16);
        return { r, s };
      }
    };
  }
});

// node_modules/sm-crypto/src/sm2/ec.js
var require_ec = __commonJS({
  "node_modules/sm-crypto/src/sm2/ec.js"(exports2, module2) {
    var { BigInteger } = require_jsbn();
    var TWO = new BigInteger("2");
    var THREE = new BigInteger("3");
    var ECFieldElementFp = class _ECFieldElementFp {
      constructor(q, x) {
        this.x = x;
        this.q = q;
      }
      /**
       * 判断相等
       */
      equals(other) {
        if (other === this) return true;
        return this.q.equals(other.q) && this.x.equals(other.x);
      }
      /**
       * 返回具体数值
       */
      toBigInteger() {
        return this.x;
      }
      /**
       * 取反
       */
      negate() {
        return new _ECFieldElementFp(this.q, this.x.negate().mod(this.q));
      }
      /**
       * 相加
       */
      add(b) {
        return new _ECFieldElementFp(this.q, this.x.add(b.toBigInteger()).mod(this.q));
      }
      /**
       * 相减
       */
      subtract(b) {
        return new _ECFieldElementFp(this.q, this.x.subtract(b.toBigInteger()).mod(this.q));
      }
      /**
       * 相乘
       */
      multiply(b) {
        return new _ECFieldElementFp(this.q, this.x.multiply(b.toBigInteger()).mod(this.q));
      }
      /**
       * 相除
       */
      divide(b) {
        return new _ECFieldElementFp(this.q, this.x.multiply(b.toBigInteger().modInverse(this.q)).mod(this.q));
      }
      /**
       * 平方
       */
      square() {
        return new _ECFieldElementFp(this.q, this.x.square().mod(this.q));
      }
    };
    var ECPointFp = class _ECPointFp {
      constructor(curve, x, y, z) {
        this.curve = curve;
        this.x = x;
        this.y = y;
        this.z = z == null ? BigInteger.ONE : z;
        this.zinv = null;
      }
      getX() {
        if (this.zinv === null) this.zinv = this.z.modInverse(this.curve.q);
        return this.curve.fromBigInteger(this.x.toBigInteger().multiply(this.zinv).mod(this.curve.q));
      }
      getY() {
        if (this.zinv === null) this.zinv = this.z.modInverse(this.curve.q);
        return this.curve.fromBigInteger(this.y.toBigInteger().multiply(this.zinv).mod(this.curve.q));
      }
      /**
       * 判断相等
       */
      equals(other) {
        if (other === this) return true;
        if (this.isInfinity()) return other.isInfinity();
        if (other.isInfinity()) return this.isInfinity();
        const u = other.y.toBigInteger().multiply(this.z).subtract(this.y.toBigInteger().multiply(other.z)).mod(this.curve.q);
        if (!u.equals(BigInteger.ZERO)) return false;
        const v = other.x.toBigInteger().multiply(this.z).subtract(this.x.toBigInteger().multiply(other.z)).mod(this.curve.q);
        return v.equals(BigInteger.ZERO);
      }
      /**
       * 是否是无穷远点
       */
      isInfinity() {
        if (this.x === null && this.y === null) return true;
        return this.z.equals(BigInteger.ZERO) && !this.y.toBigInteger().equals(BigInteger.ZERO);
      }
      /**
       * 取反，x 轴对称点
       */
      negate() {
        return new _ECPointFp(this.curve, this.x, this.y.negate(), this.z);
      }
      /**
       * 相加
       *
       * 标准射影坐标系：
       *
       * λ1 = x1 * z2
       * λ2 = x2 * z1
       * λ3 = λ1 − λ2
       * λ4 = y1 * z2
       * λ5 = y2 * z1
       * λ6 = λ4 − λ5
       * λ7 = λ1 + λ2
       * λ8 = z1 * z2
       * λ9 = λ3^2
       * λ10 = λ3 * λ9
       * λ11 = λ8 * λ6^2 − λ7 * λ9
       * x3 = λ3 * λ11
       * y3 = λ6 * (λ9 * λ1 − λ11) − λ4 * λ10
       * z3 = λ10 * λ8
       */
      add(b) {
        if (this.isInfinity()) return b;
        if (b.isInfinity()) return this;
        const x1 = this.x.toBigInteger();
        const y1 = this.y.toBigInteger();
        const z1 = this.z;
        const x2 = b.x.toBigInteger();
        const y2 = b.y.toBigInteger();
        const z2 = b.z;
        const q = this.curve.q;
        const w1 = x1.multiply(z2).mod(q);
        const w2 = x2.multiply(z1).mod(q);
        const w3 = w1.subtract(w2);
        const w4 = y1.multiply(z2).mod(q);
        const w5 = y2.multiply(z1).mod(q);
        const w6 = w4.subtract(w5);
        if (BigInteger.ZERO.equals(w3)) {
          if (BigInteger.ZERO.equals(w6)) {
            return this.twice();
          }
          return this.curve.infinity;
        }
        const w7 = w1.add(w2);
        const w8 = z1.multiply(z2).mod(q);
        const w9 = w3.square().mod(q);
        const w10 = w3.multiply(w9).mod(q);
        const w11 = w8.multiply(w6.square()).subtract(w7.multiply(w9)).mod(q);
        const x3 = w3.multiply(w11).mod(q);
        const y3 = w6.multiply(w9.multiply(w1).subtract(w11)).subtract(w4.multiply(w10)).mod(q);
        const z3 = w10.multiply(w8).mod(q);
        return new _ECPointFp(this.curve, this.curve.fromBigInteger(x3), this.curve.fromBigInteger(y3), z3);
      }
      /**
       * 自加
       *
       * 标准射影坐标系：
       *
       * λ1 = 3 * x1^2 + a * z1^2
       * λ2 = 2 * y1 * z1
       * λ3 = y1^2
       * λ4 = λ3 * x1 * z1
       * λ5 = λ2^2
       * λ6 = λ1^2 − 8 * λ4
       * x3 = λ2 * λ6
       * y3 = λ1 * (4 * λ4 − λ6) − 2 * λ5 * λ3
       * z3 = λ2 * λ5
       */
      twice() {
        if (this.isInfinity()) return this;
        if (!this.y.toBigInteger().signum()) return this.curve.infinity;
        const x1 = this.x.toBigInteger();
        const y1 = this.y.toBigInteger();
        const z1 = this.z;
        const q = this.curve.q;
        const a = this.curve.a.toBigInteger();
        const w1 = x1.square().multiply(THREE).add(a.multiply(z1.square())).mod(q);
        const w2 = y1.shiftLeft(1).multiply(z1).mod(q);
        const w3 = y1.square().mod(q);
        const w4 = w3.multiply(x1).multiply(z1).mod(q);
        const w5 = w2.square().mod(q);
        const w6 = w1.square().subtract(w4.shiftLeft(3)).mod(q);
        const x3 = w2.multiply(w6).mod(q);
        const y3 = w1.multiply(w4.shiftLeft(2).subtract(w6)).subtract(w5.shiftLeft(1).multiply(w3)).mod(q);
        const z3 = w2.multiply(w5).mod(q);
        return new _ECPointFp(this.curve, this.curve.fromBigInteger(x3), this.curve.fromBigInteger(y3), z3);
      }
      /**
       * 倍点计算
       */
      multiply(k) {
        if (this.isInfinity()) return this;
        if (!k.signum()) return this.curve.infinity;
        const k3 = k.multiply(THREE);
        const neg = this.negate();
        let Q = this;
        for (let i = k3.bitLength() - 2; i > 0; i--) {
          Q = Q.twice();
          const k3Bit = k3.testBit(i);
          const kBit = k.testBit(i);
          if (k3Bit !== kBit) {
            Q = Q.add(k3Bit ? this : neg);
          }
        }
        return Q;
      }
    };
    var ECCurveFp = class {
      constructor(q, a, b) {
        this.q = q;
        this.a = this.fromBigInteger(a);
        this.b = this.fromBigInteger(b);
        this.infinity = new ECPointFp(this, null, null);
      }
      /**
       * 判断两个椭圆曲线是否相等
       */
      equals(other) {
        if (other === this) return true;
        return this.q.equals(other.q) && this.a.equals(other.a) && this.b.equals(other.b);
      }
      /**
       * 生成椭圆曲线域元素
       */
      fromBigInteger(x) {
        return new ECFieldElementFp(this.q, x);
      }
      /**
       * 解析 16 进制串为椭圆曲线点
       */
      decodePointHex(s) {
        switch (parseInt(s.substr(0, 2), 16)) {
          // 第一个字节
          case 0:
            return this.infinity;
          case 2:
          case 3:
            const x = this.fromBigInteger(new BigInteger(s.substr(2), 16));
            let y = this.fromBigInteger(x.multiply(x.square()).add(
              x.multiply(this.a)
            ).add(this.b).toBigInteger().modPow(
              this.q.divide(new BigInteger("4")).add(BigInteger.ONE),
              this.q
            ));
            if (!y.toBigInteger().mod(TWO).equals(new BigInteger(s.substr(0, 2), 16).subtract(TWO))) {
              y = y.negate();
            }
            return new ECPointFp(this, x, y);
          case 4:
          case 6:
          case 7:
            const len = (s.length - 2) / 2;
            const xHex = s.substr(2, len);
            const yHex = s.substr(len + 2, len);
            return new ECPointFp(this, this.fromBigInteger(new BigInteger(xHex, 16)), this.fromBigInteger(new BigInteger(yHex, 16)));
          default:
            return null;
        }
      }
    };
    module2.exports = {
      ECPointFp,
      ECCurveFp
    };
  }
});

// node_modules/sm-crypto/src/sm2/utils.js
var require_utils = __commonJS({
  "node_modules/sm-crypto/src/sm2/utils.js"(exports2, module2) {
    var { BigInteger, SecureRandom } = require_jsbn();
    var { ECCurveFp } = require_ec();
    var rng = new SecureRandom();
    var { curve, G, n } = generateEcparam();
    function getGlobalCurve() {
      return curve;
    }
    function generateEcparam() {
      const p = new BigInteger("FFFFFFFEFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF00000000FFFFFFFFFFFFFFFF", 16);
      const a = new BigInteger("FFFFFFFEFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF00000000FFFFFFFFFFFFFFFC", 16);
      const b = new BigInteger("28E9FA9E9D9F5E344D5A9E4BCF6509A7F39789F515AB8F92DDBCBD414D940E93", 16);
      const curve2 = new ECCurveFp(p, a, b);
      const gxHex = "32C4AE2C1F1981195F9904466A39C9948FE30BBFF2660BE1715A4589334C74C7";
      const gyHex = "BC3736A2F4F6779C59BDCEE36B692153D0A9877CC62A474002DF32E52139F0A0";
      const G2 = curve2.decodePointHex("04" + gxHex + gyHex);
      const n2 = new BigInteger("FFFFFFFEFFFFFFFFFFFFFFFFFFFFFFFF7203DF6B21C6052B53BBF40939D54123", 16);
      return { curve: curve2, G: G2, n: n2 };
    }
    function generateKeyPairHex(a, b, c) {
      const random = a ? new BigInteger(a, b, c) : new BigInteger(n.bitLength(), rng);
      const d = random.mod(n.subtract(BigInteger.ONE)).add(BigInteger.ONE);
      const privateKey = leftPad(d.toString(16), 64);
      const P = G.multiply(d);
      const Px = leftPad(P.getX().toBigInteger().toString(16), 64);
      const Py = leftPad(P.getY().toBigInteger().toString(16), 64);
      const publicKey = "04" + Px + Py;
      return { privateKey, publicKey };
    }
    function compressPublicKeyHex(s) {
      if (s.length !== 130) throw new Error("Invalid public key to compress");
      const len = (s.length - 2) / 2;
      const xHex = s.substr(2, len);
      const y = new BigInteger(s.substr(len + 2, len), 16);
      let prefix = "03";
      if (y.mod(new BigInteger("2")).equals(BigInteger.ZERO)) prefix = "02";
      return prefix + xHex;
    }
    function utf8ToHex(input) {
      input = unescape(encodeURIComponent(input));
      const length = input.length;
      const words = [];
      for (let i = 0; i < length; i++) {
        words[i >>> 2] |= (input.charCodeAt(i) & 255) << 24 - i % 4 * 8;
      }
      const hexChars = [];
      for (let i = 0; i < length; i++) {
        const bite = words[i >>> 2] >>> 24 - i % 4 * 8 & 255;
        hexChars.push((bite >>> 4).toString(16));
        hexChars.push((bite & 15).toString(16));
      }
      return hexChars.join("");
    }
    function leftPad(input, num) {
      if (input.length >= num) return input;
      return new Array(num - input.length + 1).join("0") + input;
    }
    function arrayToHex(arr) {
      return arr.map((item) => {
        item = item.toString(16);
        return item.length === 1 ? "0" + item : item;
      }).join("");
    }
    function arrayToUtf8(arr) {
      const words = [];
      let j = 0;
      for (let i = 0; i < arr.length * 2; i += 2) {
        words[i >>> 3] |= parseInt(arr[j], 10) << 24 - i % 8 * 4;
        j++;
      }
      try {
        const latin1Chars = [];
        for (let i = 0; i < arr.length; i++) {
          const bite = words[i >>> 2] >>> 24 - i % 4 * 8 & 255;
          latin1Chars.push(String.fromCharCode(bite));
        }
        return decodeURIComponent(escape(latin1Chars.join("")));
      } catch (e) {
        throw new Error("Malformed UTF-8 data");
      }
    }
    function hexToArray(hexStr) {
      const words = [];
      let hexStrLength = hexStr.length;
      if (hexStrLength % 2 !== 0) {
        hexStr = leftPad(hexStr, hexStrLength + 1);
      }
      hexStrLength = hexStr.length;
      for (let i = 0; i < hexStrLength; i += 2) {
        words.push(parseInt(hexStr.substr(i, 2), 16));
      }
      return words;
    }
    function verifyPublicKey(publicKey) {
      const point = curve.decodePointHex(publicKey);
      if (!point) return false;
      const x = point.getX();
      const y = point.getY();
      return y.square().equals(x.multiply(x.square()).add(x.multiply(curve.a)).add(curve.b));
    }
    function comparePublicKeyHex(publicKey1, publicKey2) {
      const point1 = curve.decodePointHex(publicKey1);
      if (!point1) return false;
      const point2 = curve.decodePointHex(publicKey2);
      if (!point2) return false;
      return point1.equals(point2);
    }
    module2.exports = {
      getGlobalCurve,
      generateEcparam,
      generateKeyPairHex,
      compressPublicKeyHex,
      utf8ToHex,
      leftPad,
      arrayToHex,
      arrayToUtf8,
      hexToArray,
      verifyPublicKey,
      comparePublicKeyHex
    };
  }
});

// node_modules/sm-crypto/src/sm2/sm3.js
var require_sm3 = __commonJS({
  "node_modules/sm-crypto/src/sm2/sm3.js"(exports2, module2) {
    var W = new Uint32Array(68);
    var M = new Uint32Array(64);
    function rotl(x, n) {
      const s = n & 31;
      return x << s | x >>> 32 - s;
    }
    function xor(x, y) {
      const result = [];
      for (let i = x.length - 1; i >= 0; i--) result[i] = (x[i] ^ y[i]) & 255;
      return result;
    }
    function P0(X) {
      return X ^ rotl(X, 9) ^ rotl(X, 17);
    }
    function P1(X) {
      return X ^ rotl(X, 15) ^ rotl(X, 23);
    }
    function sm3(array) {
      let len = array.length * 8;
      let k = len % 512;
      k = k >= 448 ? 512 - k % 448 - 1 : 448 - k - 1;
      const kArr = new Array((k - 7) / 8);
      const lenArr = new Array(8);
      for (let i = 0, len2 = kArr.length; i < len2; i++) kArr[i] = 0;
      for (let i = 0, len2 = lenArr.length; i < len2; i++) lenArr[i] = 0;
      len = len.toString(2);
      for (let i = 7; i >= 0; i--) {
        if (len.length > 8) {
          const start = len.length - 8;
          lenArr[i] = parseInt(len.substr(start), 2);
          len = len.substr(0, start);
        } else if (len.length > 0) {
          lenArr[i] = parseInt(len, 2);
          len = "";
        }
      }
      const m = new Uint8Array([...array, 128, ...kArr, ...lenArr]);
      const dataView = new DataView(m.buffer, 0);
      const n = m.length / 64;
      const V = new Uint32Array([1937774191, 1226093241, 388252375, 3666478592, 2842636476, 372324522, 3817729613, 2969243214]);
      for (let i = 0; i < n; i++) {
        W.fill(0);
        M.fill(0);
        const start = 16 * i;
        for (let j = 0; j < 16; j++) {
          W[j] = dataView.getUint32((start + j) * 4, false);
        }
        for (let j = 16; j < 68; j++) {
          W[j] = P1(W[j - 16] ^ W[j - 9] ^ rotl(W[j - 3], 15)) ^ rotl(W[j - 13], 7) ^ W[j - 6];
        }
        for (let j = 0; j < 64; j++) {
          M[j] = W[j] ^ W[j + 4];
        }
        const T1 = 2043430169;
        const T2 = 2055708042;
        let A = V[0];
        let B = V[1];
        let C = V[2];
        let D = V[3];
        let E = V[4];
        let F = V[5];
        let G = V[6];
        let H = V[7];
        let SS1;
        let SS2;
        let TT1;
        let TT2;
        let T;
        for (let j = 0; j < 64; j++) {
          T = j >= 0 && j <= 15 ? T1 : T2;
          SS1 = rotl(rotl(A, 12) + E + rotl(T, j), 7);
          SS2 = SS1 ^ rotl(A, 12);
          TT1 = (j >= 0 && j <= 15 ? A ^ B ^ C : A & B | A & C | B & C) + D + SS2 + M[j];
          TT2 = (j >= 0 && j <= 15 ? E ^ F ^ G : E & F | ~E & G) + H + SS1 + W[j];
          D = C;
          C = rotl(B, 9);
          B = A;
          A = TT1;
          H = G;
          G = rotl(F, 19);
          F = E;
          E = P0(TT2);
        }
        V[0] ^= A;
        V[1] ^= B;
        V[2] ^= C;
        V[3] ^= D;
        V[4] ^= E;
        V[5] ^= F;
        V[6] ^= G;
        V[7] ^= H;
      }
      const result = [];
      for (let i = 0, len2 = V.length; i < len2; i++) {
        const word = V[i];
        result.push((word & 4278190080) >>> 24, (word & 16711680) >>> 16, (word & 65280) >>> 8, word & 255);
      }
      return result;
    }
    var blockLen = 64;
    var iPad = new Uint8Array(blockLen);
    var oPad = new Uint8Array(blockLen);
    for (let i = 0; i < blockLen; i++) {
      iPad[i] = 54;
      oPad[i] = 92;
    }
    function hmac(input, key) {
      if (key.length > blockLen) key = sm3(key);
      while (key.length < blockLen) key.push(0);
      const iPadKey = xor(key, iPad);
      const oPadKey = xor(key, oPad);
      const hash = sm3([...iPadKey, ...input]);
      return sm3([...oPadKey, ...hash]);
    }
    module2.exports = {
      sm3,
      hmac
    };
  }
});

// node_modules/sm-crypto/src/sm2/index.js
var require_sm2 = __commonJS({
  "node_modules/sm-crypto/src/sm2/index.js"(exports2, module2) {
    var { BigInteger } = require_jsbn();
    var { encodeDer, decodeDer } = require_asn1();
    var _ = require_utils();
    var sm3 = require_sm3().sm3;
    var { G, curve, n } = _.generateEcparam();
    var C1C2C3 = 0;
    function doEncrypt(msg, publicKey, cipherMode = 1) {
      msg = typeof msg === "string" ? _.hexToArray(_.utf8ToHex(msg)) : Array.prototype.slice.call(msg);
      publicKey = _.getGlobalCurve().decodePointHex(publicKey);
      const keypair = _.generateKeyPairHex();
      const k = new BigInteger(keypair.privateKey, 16);
      let c1 = keypair.publicKey;
      if (c1.length > 128) c1 = c1.substr(c1.length - 128);
      const p = publicKey.multiply(k);
      const x2 = _.hexToArray(_.leftPad(p.getX().toBigInteger().toRadix(16), 64));
      const y2 = _.hexToArray(_.leftPad(p.getY().toBigInteger().toRadix(16), 64));
      const c3 = _.arrayToHex(sm3([].concat(x2, msg, y2)));
      let ct = 1;
      let offset = 0;
      let t = [];
      const z = [].concat(x2, y2);
      const nextT = () => {
        t = sm3([...z, ct >> 24 & 255, ct >> 16 & 255, ct >> 8 & 255, ct & 255]);
        ct++;
        offset = 0;
      };
      nextT();
      for (let i = 0, len = msg.length; i < len; i++) {
        if (offset === t.length) nextT();
        msg[i] ^= t[offset++] & 255;
      }
      const c2 = _.arrayToHex(msg);
      return cipherMode === C1C2C3 ? c1 + c2 + c3 : c1 + c3 + c2;
    }
    function doDecrypt(encryptData, privateKey, cipherMode = 1, {
      output = "string"
    } = {}) {
      privateKey = new BigInteger(privateKey, 16);
      let c3 = encryptData.substr(128, 64);
      let c2 = encryptData.substr(128 + 64);
      if (cipherMode === C1C2C3) {
        c3 = encryptData.substr(encryptData.length - 64);
        c2 = encryptData.substr(128, encryptData.length - 128 - 64);
      }
      const msg = _.hexToArray(c2);
      const c1 = _.getGlobalCurve().decodePointHex("04" + encryptData.substr(0, 128));
      if (!c1 || !_.verifyPublicKey("04" + encryptData.substr(0, 128))) {
        return output === "array" ? [] : "";
      }
      const p = c1.multiply(privateKey);
      const x2 = _.hexToArray(_.leftPad(p.getX().toBigInteger().toRadix(16), 64));
      const y2 = _.hexToArray(_.leftPad(p.getY().toBigInteger().toRadix(16), 64));
      let ct = 1;
      let offset = 0;
      let t = [];
      const z = [].concat(x2, y2);
      const nextT = () => {
        t = sm3([...z, ct >> 24 & 255, ct >> 16 & 255, ct >> 8 & 255, ct & 255]);
        ct++;
        offset = 0;
      };
      nextT();
      for (let i = 0, len = msg.length; i < len; i++) {
        if (offset === t.length) nextT();
        msg[i] ^= t[offset++] & 255;
      }
      const checkC3 = _.arrayToHex(sm3([].concat(x2, msg, y2)));
      if (checkC3 === c3.toLowerCase()) {
        return output === "array" ? msg : _.arrayToUtf8(msg);
      } else {
        return output === "array" ? [] : "";
      }
    }
    function doSignature(msg, privateKey, {
      pointPool,
      der,
      hash = true,
      publicKey,
      userId
    } = {}) {
      let hashHex = typeof msg === "string" ? _.utf8ToHex(msg) : _.arrayToHex(msg);
      if (hash) {
        publicKey = publicKey || getPublicKeyFromPrivateKey(privateKey);
        hashHex = getHash(hashHex, publicKey, userId);
      }
      const dA = new BigInteger(privateKey, 16);
      const e = new BigInteger(hashHex, 16);
      let k = null;
      let r = null;
      let s = null;
      do {
        do {
          let point;
          if (pointPool && pointPool.length) {
            point = pointPool.pop();
          } else {
            point = getPoint();
          }
          k = point.k;
          r = e.add(point.x1).mod(n);
        } while (r.equals(BigInteger.ZERO) || r.add(k).equals(n));
        s = dA.add(BigInteger.ONE).modInverse(n).multiply(k.subtract(r.multiply(dA))).mod(n);
      } while (s.equals(BigInteger.ZERO));
      if (der) return encodeDer(r, s);
      return _.leftPad(r.toString(16), 64) + _.leftPad(s.toString(16), 64);
    }
    function doVerifySignature(msg, signHex, publicKey, { der, hash = true, userId } = {}) {
      let hashHex = typeof msg === "string" ? _.utf8ToHex(msg) : _.arrayToHex(msg);
      if (hash) {
        hashHex = getHash(hashHex, publicKey, userId);
      }
      let r;
      let s;
      if (der) {
        const decodeDerObj = decodeDer(signHex);
        r = decodeDerObj.r;
        s = decodeDerObj.s;
      } else {
        r = new BigInteger(signHex.substring(0, 64), 16);
        s = new BigInteger(signHex.substring(64), 16);
      }
      const nSubOne = n.subtract(BigInteger.ONE);
      if (r.compareTo(BigInteger.ONE) < 0 || r.compareTo(nSubOne) > 0) return false;
      if (s.compareTo(BigInteger.ONE) < 0 || s.compareTo(nSubOne) > 0) return false;
      const PA = curve.decodePointHex(publicKey);
      if (!PA || !_.verifyPublicKey(publicKey)) return false;
      const e = new BigInteger(hashHex, 16);
      const t = r.add(s).mod(n);
      if (t.equals(BigInteger.ZERO)) return false;
      const x1y1 = G.multiply(s).add(PA.multiply(t));
      const R = e.add(x1y1.getX().toBigInteger()).mod(n);
      return r.equals(R);
    }
    function getHash(hashHex, publicKey, userId = "1234567812345678") {
      userId = _.utf8ToHex(userId);
      const a = _.leftPad(G.curve.a.toBigInteger().toRadix(16), 64);
      const b = _.leftPad(G.curve.b.toBigInteger().toRadix(16), 64);
      const gx = _.leftPad(G.getX().toBigInteger().toRadix(16), 64);
      const gy = _.leftPad(G.getY().toBigInteger().toRadix(16), 64);
      let px;
      let py;
      if (publicKey.length === 128) {
        px = publicKey.substr(0, 64);
        py = publicKey.substr(64, 64);
      } else {
        const point = G.curve.decodePointHex(publicKey);
        px = _.leftPad(point.getX().toBigInteger().toRadix(16), 64);
        py = _.leftPad(point.getY().toBigInteger().toRadix(16), 64);
      }
      const data = _.hexToArray(userId + a + b + gx + gy + px + py);
      const entl = userId.length * 4;
      data.unshift(entl & 255);
      data.unshift(entl >> 8 & 255);
      const z = sm3(data);
      return _.arrayToHex(sm3(z.concat(_.hexToArray(hashHex))));
    }
    function getPublicKeyFromPrivateKey(privateKey) {
      const PA = G.multiply(new BigInteger(privateKey, 16));
      const x = _.leftPad(PA.getX().toBigInteger().toString(16), 64);
      const y = _.leftPad(PA.getY().toBigInteger().toString(16), 64);
      return "04" + x + y;
    }
    function getPoint() {
      const keypair = _.generateKeyPairHex();
      const PA = curve.decodePointHex(keypair.publicKey);
      keypair.k = new BigInteger(keypair.privateKey, 16);
      keypair.x1 = PA.getX().toBigInteger();
      return keypair;
    }
    module2.exports = {
      generateKeyPairHex: _.generateKeyPairHex,
      compressPublicKeyHex: _.compressPublicKeyHex,
      comparePublicKeyHex: _.comparePublicKeyHex,
      doEncrypt,
      doDecrypt,
      doSignature,
      doVerifySignature,
      getPublicKeyFromPrivateKey,
      getPoint,
      verifyPublicKey: _.verifyPublicKey
    };
  }
});

// node_modules/sm-crypto/src/sm3/index.js
var require_sm32 = __commonJS({
  "node_modules/sm-crypto/src/sm3/index.js"(exports2, module2) {
    var { sm3, hmac } = require_sm3();
    function leftPad(input, num) {
      if (input.length >= num) return input;
      return new Array(num - input.length + 1).join("0") + input;
    }
    function ArrayToHex(arr) {
      return arr.map((item) => {
        item = item.toString(16);
        return item.length === 1 ? "0" + item : item;
      }).join("");
    }
    function hexToArray(hexStr) {
      const words = [];
      let hexStrLength = hexStr.length;
      if (hexStrLength % 2 !== 0) {
        hexStr = leftPad(hexStr, hexStrLength + 1);
      }
      hexStrLength = hexStr.length;
      for (let i = 0; i < hexStrLength; i += 2) {
        words.push(parseInt(hexStr.substr(i, 2), 16));
      }
      return words;
    }
    function utf8ToArray(str) {
      const arr = [];
      for (let i = 0, len = str.length; i < len; i++) {
        const point = str.codePointAt(i);
        if (point <= 127) {
          arr.push(point);
        } else if (point <= 2047) {
          arr.push(192 | point >>> 6);
          arr.push(128 | point & 63);
        } else if (point <= 55295 || point >= 57344 && point <= 65535) {
          arr.push(224 | point >>> 12);
          arr.push(128 | point >>> 6 & 63);
          arr.push(128 | point & 63);
        } else if (point >= 65536 && point <= 1114111) {
          i++;
          arr.push(240 | point >>> 18 & 28);
          arr.push(128 | point >>> 12 & 63);
          arr.push(128 | point >>> 6 & 63);
          arr.push(128 | point & 63);
        } else {
          arr.push(point);
          throw new Error("input is not supported");
        }
      }
      return arr;
    }
    module2.exports = function(input, options) {
      input = typeof input === "string" ? utf8ToArray(input) : Array.prototype.slice.call(input);
      if (options) {
        const mode = options.mode || "hmac";
        if (mode !== "hmac") throw new Error("invalid mode");
        let key = options.key;
        if (!key) throw new Error("invalid key");
        key = typeof key === "string" ? hexToArray(key) : Array.prototype.slice.call(key);
        return ArrayToHex(hmac(input, key));
      }
      return ArrayToHex(sm3(input));
    };
  }
});

// node_modules/sm-crypto/src/sm4/index.js
var require_sm4 = __commonJS({
  "node_modules/sm-crypto/src/sm4/index.js"(exports2, module2) {
    var DECRYPT = 0;
    var ROUND = 32;
    var BLOCK = 16;
    var Sbox = [
      214,
      144,
      233,
      254,
      204,
      225,
      61,
      183,
      22,
      182,
      20,
      194,
      40,
      251,
      44,
      5,
      43,
      103,
      154,
      118,
      42,
      190,
      4,
      195,
      170,
      68,
      19,
      38,
      73,
      134,
      6,
      153,
      156,
      66,
      80,
      244,
      145,
      239,
      152,
      122,
      51,
      84,
      11,
      67,
      237,
      207,
      172,
      98,
      228,
      179,
      28,
      169,
      201,
      8,
      232,
      149,
      128,
      223,
      148,
      250,
      117,
      143,
      63,
      166,
      71,
      7,
      167,
      252,
      243,
      115,
      23,
      186,
      131,
      89,
      60,
      25,
      230,
      133,
      79,
      168,
      104,
      107,
      129,
      178,
      113,
      100,
      218,
      139,
      248,
      235,
      15,
      75,
      112,
      86,
      157,
      53,
      30,
      36,
      14,
      94,
      99,
      88,
      209,
      162,
      37,
      34,
      124,
      59,
      1,
      33,
      120,
      135,
      212,
      0,
      70,
      87,
      159,
      211,
      39,
      82,
      76,
      54,
      2,
      231,
      160,
      196,
      200,
      158,
      234,
      191,
      138,
      210,
      64,
      199,
      56,
      181,
      163,
      247,
      242,
      206,
      249,
      97,
      21,
      161,
      224,
      174,
      93,
      164,
      155,
      52,
      26,
      85,
      173,
      147,
      50,
      48,
      245,
      140,
      177,
      227,
      29,
      246,
      226,
      46,
      130,
      102,
      202,
      96,
      192,
      41,
      35,
      171,
      13,
      83,
      78,
      111,
      213,
      219,
      55,
      69,
      222,
      253,
      142,
      47,
      3,
      255,
      106,
      114,
      109,
      108,
      91,
      81,
      141,
      27,
      175,
      146,
      187,
      221,
      188,
      127,
      17,
      217,
      92,
      65,
      31,
      16,
      90,
      216,
      10,
      193,
      49,
      136,
      165,
      205,
      123,
      189,
      45,
      116,
      208,
      18,
      184,
      229,
      180,
      176,
      137,
      105,
      151,
      74,
      12,
      150,
      119,
      126,
      101,
      185,
      241,
      9,
      197,
      110,
      198,
      132,
      24,
      240,
      125,
      236,
      58,
      220,
      77,
      32,
      121,
      238,
      95,
      62,
      215,
      203,
      57,
      72
    ];
    var CK = [
      462357,
      472066609,
      943670861,
      1415275113,
      1886879365,
      2358483617,
      2830087869,
      3301692121,
      3773296373,
      4228057617,
      404694573,
      876298825,
      1347903077,
      1819507329,
      2291111581,
      2762715833,
      3234320085,
      3705924337,
      4177462797,
      337322537,
      808926789,
      1280531041,
      1752135293,
      2223739545,
      2695343797,
      3166948049,
      3638552301,
      4110090761,
      269950501,
      741554753,
      1213159005,
      1684763257
    ];
    function hexToArray(str) {
      const arr = [];
      for (let i = 0, len = str.length; i < len; i += 2) {
        arr.push(parseInt(str.substr(i, 2), 16));
      }
      return arr;
    }
    function ArrayToHex(arr) {
      return arr.map((item) => {
        item = item.toString(16);
        return item.length === 1 ? "0" + item : item;
      }).join("");
    }
    function utf8ToArray(str) {
      const arr = [];
      for (let i = 0, len = str.length; i < len; i++) {
        const point = str.codePointAt(i);
        if (point <= 127) {
          arr.push(point);
        } else if (point <= 2047) {
          arr.push(192 | point >>> 6);
          arr.push(128 | point & 63);
        } else if (point <= 55295 || point >= 57344 && point <= 65535) {
          arr.push(224 | point >>> 12);
          arr.push(128 | point >>> 6 & 63);
          arr.push(128 | point & 63);
        } else if (point >= 65536 && point <= 1114111) {
          i++;
          arr.push(240 | point >>> 18 & 28);
          arr.push(128 | point >>> 12 & 63);
          arr.push(128 | point >>> 6 & 63);
          arr.push(128 | point & 63);
        } else {
          arr.push(point);
          throw new Error("input is not supported");
        }
      }
      return arr;
    }
    function arrayToUtf8(arr) {
      const str = [];
      for (let i = 0, len = arr.length; i < len; i++) {
        if (arr[i] >= 240 && arr[i] <= 247) {
          str.push(String.fromCodePoint(((arr[i] & 7) << 18) + ((arr[i + 1] & 63) << 12) + ((arr[i + 2] & 63) << 6) + (arr[i + 3] & 63)));
          i += 3;
        } else if (arr[i] >= 224 && arr[i] <= 239) {
          str.push(String.fromCodePoint(((arr[i] & 15) << 12) + ((arr[i + 1] & 63) << 6) + (arr[i + 2] & 63)));
          i += 2;
        } else if (arr[i] >= 192 && arr[i] <= 223) {
          str.push(String.fromCodePoint(((arr[i] & 31) << 6) + (arr[i + 1] & 63)));
          i++;
        } else {
          str.push(String.fromCodePoint(arr[i]));
        }
      }
      return str.join("");
    }
    function rotl(x, n) {
      const s = n & 31;
      return x << s | x >>> 32 - s;
    }
    function byteSub(a) {
      return (Sbox[a >>> 24 & 255] & 255) << 24 | (Sbox[a >>> 16 & 255] & 255) << 16 | (Sbox[a >>> 8 & 255] & 255) << 8 | Sbox[a & 255] & 255;
    }
    function l1(b) {
      return b ^ rotl(b, 2) ^ rotl(b, 10) ^ rotl(b, 18) ^ rotl(b, 24);
    }
    function l2(b) {
      return b ^ rotl(b, 13) ^ rotl(b, 23);
    }
    function sms4Crypt(input, output, roundKey) {
      const x = new Array(4);
      const tmp = new Array(4);
      for (let i = 0; i < 4; i++) {
        tmp[0] = input[4 * i] & 255;
        tmp[1] = input[4 * i + 1] & 255;
        tmp[2] = input[4 * i + 2] & 255;
        tmp[3] = input[4 * i + 3] & 255;
        x[i] = tmp[0] << 24 | tmp[1] << 16 | tmp[2] << 8 | tmp[3];
      }
      for (let r = 0, mid; r < 32; r += 4) {
        mid = x[1] ^ x[2] ^ x[3] ^ roundKey[r + 0];
        x[0] ^= l1(byteSub(mid));
        mid = x[2] ^ x[3] ^ x[0] ^ roundKey[r + 1];
        x[1] ^= l1(byteSub(mid));
        mid = x[3] ^ x[0] ^ x[1] ^ roundKey[r + 2];
        x[2] ^= l1(byteSub(mid));
        mid = x[0] ^ x[1] ^ x[2] ^ roundKey[r + 3];
        x[3] ^= l1(byteSub(mid));
      }
      for (let j = 0; j < 16; j += 4) {
        output[j] = x[3 - j / 4] >>> 24 & 255;
        output[j + 1] = x[3 - j / 4] >>> 16 & 255;
        output[j + 2] = x[3 - j / 4] >>> 8 & 255;
        output[j + 3] = x[3 - j / 4] & 255;
      }
    }
    function sms4KeyExt(key, roundKey, cryptFlag) {
      const x = new Array(4);
      const tmp = new Array(4);
      for (let i = 0; i < 4; i++) {
        tmp[0] = key[0 + 4 * i] & 255;
        tmp[1] = key[1 + 4 * i] & 255;
        tmp[2] = key[2 + 4 * i] & 255;
        tmp[3] = key[3 + 4 * i] & 255;
        x[i] = tmp[0] << 24 | tmp[1] << 16 | tmp[2] << 8 | tmp[3];
      }
      x[0] ^= 2746333894;
      x[1] ^= 1453994832;
      x[2] ^= 1736282519;
      x[3] ^= 2993693404;
      for (let r = 0, mid; r < 32; r += 4) {
        mid = x[1] ^ x[2] ^ x[3] ^ CK[r + 0];
        roundKey[r + 0] = x[0] ^= l2(byteSub(mid));
        mid = x[2] ^ x[3] ^ x[0] ^ CK[r + 1];
        roundKey[r + 1] = x[1] ^= l2(byteSub(mid));
        mid = x[3] ^ x[0] ^ x[1] ^ CK[r + 2];
        roundKey[r + 2] = x[2] ^= l2(byteSub(mid));
        mid = x[0] ^ x[1] ^ x[2] ^ CK[r + 3];
        roundKey[r + 3] = x[3] ^= l2(byteSub(mid));
      }
      if (cryptFlag === DECRYPT) {
        for (let r = 0, mid; r < 16; r++) {
          mid = roundKey[r];
          roundKey[r] = roundKey[31 - r];
          roundKey[31 - r] = mid;
        }
      }
    }
    function sm4(inArray, key, cryptFlag, {
      padding = "pkcs#7",
      mode,
      iv = [],
      output = "string"
    } = {}) {
      if (mode === "cbc") {
        if (typeof iv === "string") iv = hexToArray(iv);
        if (iv.length !== 128 / 8) {
          throw new Error("iv is invalid");
        }
      }
      if (typeof key === "string") key = hexToArray(key);
      if (key.length !== 128 / 8) {
        throw new Error("key is invalid");
      }
      if (typeof inArray === "string") {
        if (cryptFlag !== DECRYPT) {
          inArray = utf8ToArray(inArray);
        } else {
          inArray = hexToArray(inArray);
        }
      } else {
        inArray = [...inArray];
      }
      if ((padding === "pkcs#5" || padding === "pkcs#7") && cryptFlag !== DECRYPT) {
        const paddingCount = BLOCK - inArray.length % BLOCK;
        for (let i = 0; i < paddingCount; i++) inArray.push(paddingCount);
      }
      const roundKey = new Array(ROUND);
      sms4KeyExt(key, roundKey, cryptFlag);
      const outArray = [];
      let lastVector = iv;
      let restLen = inArray.length;
      let point = 0;
      while (restLen >= BLOCK) {
        const input = inArray.slice(point, point + 16);
        const output2 = new Array(16);
        if (mode === "cbc") {
          for (let i = 0; i < BLOCK; i++) {
            if (cryptFlag !== DECRYPT) {
              input[i] ^= lastVector[i];
            }
          }
        }
        sms4Crypt(input, output2, roundKey);
        for (let i = 0; i < BLOCK; i++) {
          if (mode === "cbc") {
            if (cryptFlag === DECRYPT) {
              output2[i] ^= lastVector[i];
            }
          }
          outArray[point + i] = output2[i];
        }
        if (mode === "cbc") {
          if (cryptFlag !== DECRYPT) {
            lastVector = output2;
          } else {
            lastVector = input;
          }
        }
        restLen -= BLOCK;
        point += BLOCK;
      }
      if ((padding === "pkcs#5" || padding === "pkcs#7") && cryptFlag === DECRYPT) {
        const len = outArray.length;
        const paddingCount = outArray[len - 1];
        for (let i = 1; i <= paddingCount; i++) {
          if (outArray[len - i] !== paddingCount) throw new Error("padding is invalid");
        }
        outArray.splice(len - paddingCount, paddingCount);
      }
      if (output !== "array") {
        if (cryptFlag !== DECRYPT) {
          return ArrayToHex(outArray);
        } else {
          return arrayToUtf8(outArray);
        }
      } else {
        return outArray;
      }
    }
    module2.exports = {
      encrypt(inArray, key, options) {
        return sm4(inArray, key, 1, options);
      },
      decrypt(inArray, key, options) {
        return sm4(inArray, key, 0, options);
      }
    };
  }
});

// node_modules/sm-crypto/src/index.js
var require_src = __commonJS({
  "node_modules/sm-crypto/src/index.js"(exports2, module2) {
    module2.exports = {
      sm2: require_sm2(),
      sm3: require_sm32(),
      sm4: require_sm4()
    };
  }
});

// src/devdesk/sm4.cjs
var require_sm42 = __commonJS({
  "src/devdesk/sm4.cjs"(exports2, module2) {
    var { sm4 } = require_src();
    function sm4Cbc(mode, input, key, iv) {
      if (key.length !== 16 || iv.length !== 16) throw new Error("SM4 \u7684 KEY \u4E0E IV \u5FC5\u987B\u5747\u4E3A 16 \u5B57\u8282");
      const options = { mode: "cbc", iv: Array.from(iv), padding: "none", output: "array" };
      if (mode === "encrypt") {
        const pad2 = 16 - input.length % 16;
        const padded = Buffer.concat([input, Buffer.alloc(pad2, pad2)]);
        return Buffer.from(sm4.encrypt(Array.from(padded), Array.from(key), options));
      }
      if (mode !== "decrypt") throw new Error("\u4E0D\u652F\u6301\u7684 SM4 \u64CD\u4F5C");
      if (!input.length || input.length % 16 !== 0) throw new Error("SM4 \u5BC6\u6587\u957F\u5EA6\u5FC5\u987B\u662F 16 \u5B57\u8282\u7684\u6B63\u6574\u6570\u500D");
      const plain = Buffer.from(sm4.decrypt(Array.from(input), Array.from(key), options));
      const pad = plain[plain.length - 1];
      if (pad < 1 || pad > 16 || !plain.subarray(-pad).every((byte) => byte === pad)) throw new Error("SM4 \u89E3\u5BC6\u5931\u8D25\uFF1A\u5BC6\u94A5\u3001IV \u6216\u5BC6\u6587\u4E0D\u6B63\u786E\uFF08PKCS#7 \u586B\u5145\u6821\u9A8C\u5931\u8D25\uFF09");
      return plain.subarray(0, -pad);
    }
    module2.exports = { sm4Cbc };
  }
});

// src/devdesk/request-import.cjs
var require_request_import = __commonJS({
  "src/devdesk/request-import.cjs"(exports2, module2) {
    "use strict";
    var { TextDecoder } = require("node:util");
    var MAX_BYTES = 1024 * 1024;
    var MAX_TOKENS = 8192;
    var TOKEN = /^[!#$%&'*+.^_`|~\da-z-]+$/i;
    var QUERY_WARNING = "\u67E5\u8BE2\u53C2\u6570\u4FDD\u7559\u5728 URL \u4E2D\uFF0Cquery \u5B57\u6BB5\u7559\u7A7A\uFF1B\u539F\u59CB\u7F16\u7801\u548C\u91CD\u590D\u53C2\u6570\u4E0D\u91CD\u65B0\u7F16\u7801\u3002";
    var fail = (message) => {
      throw new Error(message);
    };
    var check = (condition, message) => {
      if (!condition) fail(message);
    };
    function validateUrl(url) {
      check(url && !/[\u0000-\u0020\u007f]/.test(url), "URL \u4E3A\u7A7A\u6216\u5305\u542B\u7A7A\u767D\u3001\u63A7\u5236\u5B57\u7B26\uFF0C\u8BF7\u5148\u8FDB\u884C URL \u7F16\u7801");
      check(/^https?:\/\//i.test(url) && !url.includes("\\"), "URL \u4EC5\u652F\u6301\u5B8C\u6574\u7684 HTTP \u6216 HTTPS \u5730\u5740");
      try {
        const parsed = new URL(url);
        check(parsed.hostname && ["http:", "https:"].includes(parsed.protocol), "URL \u4EC5\u652F\u6301 HTTP \u6216 HTTPS");
      } catch {
        fail("URL \u65E0\u6548\uFF0C\u8BF7\u63D0\u4F9B\u5B8C\u6574\u7684 HTTP \u6216 HTTPS \u5730\u5740");
      }
      return url;
    }
    function headerPair(line, curl = false) {
      check(!/[\u0000-\u0008\u000a-\u001f\u007f]/.test(line), "\u8BF7\u6C42\u5934\u5305\u542B\u6362\u884C\u6216\u63A7\u5236\u5B57\u7B26");
      const explicitEmpty = curl && !line.includes(":") && line.endsWith(";");
      if (explicitEmpty) line = `${line.slice(0, -1)}:`;
      const colon = line.indexOf(":");
      check(colon > 0 && TOKEN.test(line.slice(0, colon)), "\u8BF7\u6C42\u5934\u540D\u79F0\u6216\u683C\u5F0F\u65E0\u6548");
      const name = line.slice(0, colon);
      check(!name.startsWith("#"), "\u8BF7\u6C42\u6784\u5EFA\u5668\u4E0D\u652F\u6301\u4EE5 # \u5F00\u5934\u7684\u8BF7\u6C42\u5934\u540D\u79F0");
      const value = line.slice(colon + 1).replace(/^[ \t]+|[ \t]+$/g, "");
      check(!curl || explicitEmpty || value !== "", "\u4E0D\u652F\u6301 cURL \u5220\u9664\u9ED8\u8BA4\u8BF7\u6C42\u5934\u8BED\u4E49\uFF1B\u663E\u5F0F\u7A7A\u8BF7\u6C42\u5934\u8BF7\u4F7F\u7528 Name;");
      return [name, value];
    }
    function finish(method, url, headers, body, bodyPresent, format, warnings, shell) {
      check(TOKEN.test(method), "HTTP \u65B9\u6CD5\u5305\u542B\u65E0\u6548\u5B57\u7B26");
      validateUrl(url);
      if (url.includes("#")) warnings.push("URL \u7247\u6BB5\u4E0D\u968F HTTP \u8BF7\u6C42\u53D1\u9001\uFF0C\u5BFC\u51FA\u65F6\u4F1A\u79FB\u9664\u3002");
      check(!body.includes("\0"), "\u8BF7\u6C42\u4F53\u4E0D\u80FD\u5305\u542B NUL \u5B57\u7B26");
      return {
        request: { method, url, headers: headers.map(([k, v]) => `${k}: ${v}`).join("\n"), query: "", body, bodyPresent },
        detectedFormat: format,
        ...shell ? { detectedShell: shell } : {},
        warnings: [.../* @__PURE__ */ new Set([QUERY_WARNING, ...warnings])]
      };
    }
    function appendToken(tokens, value) {
      check(tokens.length < MAX_TOKENS, "\u547D\u4EE4\u53C2\u6570\u8FC7\u591A\uFF08\u6700\u591A 8192 \u4E2A\uFF09");
      check(!value.includes("\0"), "\u547D\u4EE4\u53C2\u6570\u4E0D\u80FD\u5305\u542B NUL \u5B57\u7B26");
      tokens.push(value);
    }
    function dynamicDollar(source, index) {
      return /^[\p{L}\p{N}_{\[(?*$!@#\-^]/u.test(source.slice(index + 1));
    }
    function ansiQuote(source, start) {
      const bytes = [];
      const append = (value) => {
        for (const byte of Buffer.from(value, "utf8")) bytes.push(byte);
      };
      const simple = { a: 7, b: 8, e: 27, E: 27, f: 12, n: 10, r: 13, t: 9, v: 11, "\\": 92, "'": 39, '"': 34, "?": 63 };
      let i = start;
      while (i < source.length) {
        if (source[i] === "'") {
          let value;
          try {
            value = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Uint8Array.from(bytes));
          } catch {
            fail("ANSI-C \u8F6C\u4E49\u4E0D\u662F\u6709\u6548 UTF-8 \u6587\u672C\uFF0C\u4E0D\u80FD\u5BFC\u5165\u4E8C\u8FDB\u5236\u8BF7\u6C42\u4F53");
          }
          check(!value.includes("\0"), "ANSI-C \u8F6C\u4E49\u4E0D\u80FD\u5305\u542B NUL \u5B57\u7B26");
          return { value, end: i };
        }
        if (source[i] !== "\\") {
          const begin = i;
          while (i < source.length && source[i] !== "\\" && source[i] !== "'") i++;
          append(source.slice(begin, i));
          continue;
        }
        const escape2 = source[++i];
        check(escape2 !== void 0, "ANSI-C \u5F15\u53F7\u6216\u8F6C\u4E49\u672A\u95ED\u5408");
        if (Object.hasOwn(simple, escape2)) {
          bytes.push(simple[escape2]);
          i++;
          continue;
        }
        if (/[0-7]/.test(escape2)) {
          const match = /^[0-7]{1,3}/.exec(source.slice(i))[0];
          bytes.push(parseInt(match, 8) & 255);
          i += match.length;
          continue;
        }
        if (escape2 === "x") {
          const match = /^[\da-f]{1,2}/i.exec(source.slice(i + 1));
          check(match, "ANSI-C \u5341\u516D\u8FDB\u5236\u8F6C\u4E49\u65E0\u6548");
          bytes.push(parseInt(match[0], 16));
          i += 1 + match[0].length;
          continue;
        }
        if (escape2 === "u" || escape2 === "U") {
          const digits = escape2 === "u" ? 4 : 8;
          const value = source.slice(i + 1, i + 1 + digits);
          check(new RegExp(`^[\\da-f]{${digits}}$`, "i").test(value), "ANSI-C Unicode \u8F6C\u4E49\u65E0\u6548");
          const point = parseInt(value, 16);
          check(point <= 1114111 && !(point >= 55296 && point <= 57343), "ANSI-C Unicode \u7801\u70B9\u65E0\u6548");
          append(String.fromCodePoint(point));
          i += 1 + digits;
          continue;
        }
        fail("\u4E0D\u652F\u6301\u6B64 ANSI-C \u8F6C\u4E49\uFF0C\u8BF7\u6539\u4E3A UTF-8 \u6587\u5B57");
      }
      fail("ANSI-C \u5F15\u53F7\u672A\u95ED\u5408");
    }
    function lexPosixOrPowerShell(source, shell) {
      const ps = shell === "powershell";
      const tokens = [];
      let value = "", active = false, quote = "", ended = false;
      const flush = () => {
        if (active) appendToken(tokens, value);
        value = "";
        active = false;
      };
      for (let i = 0; i < source.length; i++) {
        const c = source[i];
        check(!ps || !/[\u2018\u2019]/.test(c) && (quote === "'" || !/[\u201c\u201d]/.test(c)), "PowerShell \u5F2F\u5F15\u53F7\u5B9A\u754C\u8BED\u4E49\u6682\u4E0D\u652F\u6301\uFF0C\u8BF7\u6539\u7528\u666E\u901A\u5F15\u53F7\u6216\u9009\u62E9\u5176\u4ED6\u7EC8\u7AEF");
        if (quote === "'") {
          if (c === "'") {
            if (ps && source[i + 1] === "'") {
              value += "'";
              i++;
            } else quote = "";
          } else value += c;
          continue;
        }
        if (!quote && /[ \t\r\n]/.test(c)) {
          flush();
          if (c === "\n" || c === "\r") ended ||= tokens.length > 0;
          continue;
        }
        if (!quote && c === "#" && !active) {
          while (i < source.length && source[i] !== "\r" && source[i] !== "\n") i++;
          i--;
          continue;
        }
        check(!ended, "\u4EC5\u652F\u6301\u5355\u6761 cURL \u547D\u4EE4\uFF1B\u591A\u884C\u547D\u4EE4\u8BF7\u4F7F\u7528\u7EC8\u7AEF\u7EED\u884C\u7B26");
        const wasActive = active;
        active = true;
        if (ps && c === "`") {
          const next = source[++i];
          check(next !== void 0, "PowerShell \u53CD\u5F15\u53F7\u8F6C\u4E49\u672A\u5B8C\u6210");
          if (next === "\r" || next === "\n") {
            if (next === "\r" && source[i + 1] === "\n") i++;
            active = wasActive;
            continue;
          }
          check(next !== "u", "\u6682\u4E0D\u652F\u6301 PowerShell Unicode \u53CD\u5F15\u53F7\u8F6C\u4E49\uFF0C\u8BF7\u4F7F\u7528\u6587\u5B57");
          const escapes = { "0": "\0", a: "\x07", b: "\b", e: "\x1B", f: "\f", n: "\n", r: "\r", t: "	", v: "\v" };
          value += Object.hasOwn(escapes, next) ? escapes[next] : next;
          continue;
        }
        if (!ps && c === "\\") {
          const next = source[i + 1];
          check(next !== void 0, "Bash \u53CD\u659C\u6760\u8F6C\u4E49\u672A\u5B8C\u6210");
          if (next === "\n" || next === "\r") {
            i++;
            if (next === "\r" && source[i + 1] === "\n") i++;
            active = wasActive;
          } else if (!quote || /[$`"\\]/.test(next)) {
            value += next;
            i++;
          } else value += c;
          continue;
        }
        if (c === '"') {
          if (quote && ps && source[i + 1] === '"') {
            value += '"';
            i++;
          } else quote = quote ? "" : '"';
          continue;
        }
        if (!quote && c === "'") {
          quote = "'";
          continue;
        }
        if (!ps && !quote && c === "$" && source[i + 1] === "'") {
          const parsed = ansiQuote(source, i + 2);
          value += parsed.value;
          i = parsed.end;
          continue;
        }
        check(!(c === "$" && (dynamicDollar(source, i) || !ps && source[i + 1] === '"')), "\u4E0D\u652F\u6301\u53D8\u91CF\u3001\u547D\u4EE4\u66FF\u6362\u6216\u811A\u672C\u5C55\u5F00\uFF1B\u8BF7\u4F7F\u7528\u5B57\u9762\u91CF\u5355\u5F15\u53F7");
        check(c !== "`", "\u4E0D\u652F\u6301\u53CD\u5F15\u53F7\u547D\u4EE4\u66FF\u6362\uFF1B\u8BF7\u4F7F\u7528\u5B57\u9762\u91CF\u5355\u5F15\u53F7");
        if (!quote) {
          check(!/[;&|<>(){}]/.test(c), "\u4E0D\u652F\u6301 Shell \u7BA1\u9053\u3001\u91CD\u5B9A\u5411\u3001\u811A\u672C\u6216\u590D\u5408\u547D\u4EE4");
          check(!(ps ? /[\[\],]/.test(c) || c === "@" && value === "" : /[*?\[\]~]/.test(c)), "\u4E0D\u652F\u6301 Shell \u5C55\u5F00\u6216\u8868\u8FBE\u5F0F\uFF1B\u8BF7\u7528\u5F15\u53F7\u5305\u88F9\u5B57\u9762\u91CF");
        }
        value += c;
      }
      check(!quote, "\u547D\u4EE4\u5F15\u53F7\u672A\u95ED\u5408");
      flush();
      return tokens;
    }
    function lexCmd(source) {
      let command = "", cmdQuote = false, ended = false;
      for (let i = 0; i < source.length; i++) {
        const c = source[i];
        if (c === "^" && !cmdQuote) {
          const next = source[++i];
          check(next !== void 0, "CMD \u8131\u5B57\u7B26\u8F6C\u4E49\u672A\u5B8C\u6210");
          if (next === "\r" || next === "\n") {
            if (next === "\r" && source[i + 1] === "\n") i++;
            continue;
          }
          check(!ended, "\u4EC5\u652F\u6301\u5355\u6761 CMD \u547D\u4EE4");
          command += next;
          continue;
        }
        if (c === "\n" || c === "\r") {
          check(!cmdQuote, "CMD \u4E0D\u652F\u6301\u591A\u884C\u5F15\u53F7\u53C2\u6570");
          ended = true;
          continue;
        }
        check(!ended || /[ \t]/.test(c), "\u4EC5\u652F\u6301\u5355\u6761 CMD \u547D\u4EE4\uFF1B\u8BF7\u4F7F\u7528 ^ \u7EED\u884C");
        check(c !== "%" && c !== "!", "\u4E0D\u652F\u6301 CMD \u73AF\u5883\u53D8\u91CF\u6216\u5EF6\u8FDF\u5C55\u5F00\uFF1B\u5B57\u9762\u91CF\u8BF7\u4F7F\u7528\u672C\u5DE5\u5177\u7684 ^ \u8F6C\u4E49\u683C\u5F0F");
        if (c === '"') cmdQuote = !cmdQuote;
        check(cmdQuote || !/[&|<>()]/.test(c), "\u4E0D\u652F\u6301 CMD \u7BA1\u9053\u3001\u91CD\u5B9A\u5411\u6216\u590D\u5408\u547D\u4EE4");
        command += c;
      }
      check(!cmdQuote, "CMD \u5F15\u53F7\u672A\u95ED\u5408\u6216\u5F15\u53F7\u8BED\u4E49\u4E0D\u53D7\u652F\u6301");
      const tokens = [];
      let value = "", active = false, quote = false;
      const flush = () => {
        if (active) appendToken(tokens, value);
        value = "";
        active = false;
      };
      for (let i = 0; i < command.length; i++) {
        const c = command[i];
        if (!quote && /[ \t]/.test(c)) {
          flush();
          continue;
        }
        active = true;
        if (c === "\\") {
          let end = i;
          while (command[end] === "\\") end++;
          const count = end - i;
          if (command[end] === '"') {
            value += "\\".repeat(Math.floor(count / 2));
            if (count % 2) {
              value += '"';
              i = end;
              continue;
            }
            i = end - 1;
          } else {
            value += "\\".repeat(count);
            i = end - 1;
          }
          continue;
        }
        if (c === '"') {
          if (quote && command[i + 1] === '"') {
            value += '"';
            i++;
          } else quote = !quote;
        } else value += c;
      }
      check(!quote, "CMD/CRT \u53C2\u6570\u5F15\u53F7\u672A\u95ED\u5408");
      flush();
      return tokens;
    }
    function shellHint(source, original) {
      const leadingComments = /^(?:[ \t]*(?:#[^\r\n]*)?(?:\r\n|\r|\n))*/.exec(original)[0];
      if (/^\s*# 建议 PowerShell 7\.3\+/m.test(leadingComments)) return { shell: "powershell" };
      if (/^curl(?:\.exe)?\s+\^"/i.test(source)) return { shell: "cmd" };
      const hints = /* @__PURE__ */ new Set();
      let quote = "", singleQuoted = false;
      for (let i = 0; i < source.length; i++) {
        const c = source[i];
        if (quote === "'") {
          if (c === "'") quote = "";
          continue;
        }
        if (!quote && c === "$" && source[i + 1] === "'") hints.add("bash");
        if (c === "'" && !quote) {
          quote = "'";
          singleQuoted = true;
          continue;
        }
        if (c === '"') {
          quote = quote ? "" : '"';
          continue;
        }
        if (c === "\\" && (!quote || /[$`"\\\r\n]/.test(source[i + 1] || ""))) {
          if (/[\r\n]/.test(source[i + 1] || "") || !quote && source[i + 1] === "'") hints.add("bash");
          i++;
          continue;
        }
        if (!quote && (c === "^" || c === "`") && /[\r\n]/.test(source[i + 1] || "")) {
          hints.add(c === "^" ? "cmd" : "powershell");
          i++;
        }
      }
      check(hints.size <= 1, "\u7EC8\u7AEF\u7EED\u884C\u8BED\u6CD5\u6DF7\u7528\uFF0C\u8BF7\u9009\u62E9\u6B63\u786E\u7EC8\u7AEF\u5E76\u68C0\u67E5\u8F93\u5165");
      return { shell: [...hints][0], singleQuoted };
    }
    function tokenize(source, requested, original) {
      const lex = (shell) => shell === "cmd" ? lexCmd(source) : lexPosixOrPowerShell(source, shell);
      const hint = requested === "auto" ? shellHint(source, original) : { shell: requested };
      if (hint.shell) return { tokens: lex(hint.shell), shell: hint.shell, warnings: [] };
      let bash, ps;
      try {
        bash = lex("bash");
        ps = lex("powershell");
      } catch {
        fail("\u65E0\u6CD5\u5B89\u5168\u786E\u5B9A\u7EC8\u7AEF\u8BED\u6CD5\uFF08\u53EF\u80FD\u5305\u542B\u5C55\u5F00\u6216\u590D\u5408\u547D\u4EE4\uFF09\uFF0C\u8BF7\u9009\u62E9 inputShell \u5E76\u68C0\u67E5\u5F15\u53F7");
      }
      check(JSON.stringify(bash) === JSON.stringify(ps), "\u7EC8\u7AEF\u5F15\u53F7\u8BED\u4E49\u4E0D\u660E\u786E\uFF0C\u8BF7\u663E\u5F0F\u9009\u62E9 Bash \u6216 PowerShell");
      if (!hint.singleQuoted) {
        let cmd;
        try {
          cmd = lex("cmd");
        } catch {
          fail("CMD \u5C55\u5F00\u4E0E\u5176\u4ED6\u7EC8\u7AEF\u7684\u5B57\u9762\u91CF\u8BED\u4E49\u53EF\u80FD\u4E0D\u540C\uFF0C\u8BF7\u663E\u5F0F\u9009\u62E9 inputShell");
        }
        check(JSON.stringify(cmd) === JSON.stringify(bash), "\u7EC8\u7AEF\u8F6C\u4E49\u8BED\u4E49\u4E0D\u660E\u786E\uFF0C\u8BF7\u663E\u5F0F\u9009\u62E9 inputShell");
      }
      return { tokens: bash, warnings: ["\u672A\u53D1\u73B0\u53EF\u533A\u5206\u7EC8\u7AEF\u7684\u8BED\u6CD5\uFF1B\u6309 Bash/PowerShell \u4E00\u81F4\u7684\u5B57\u9762\u91CF\u89E3\u6790\uFF0C\u672A\u63A8\u65AD\u7EC8\u7AEF\u3002"] };
    }
    var VALUE_OPTIONS = /* @__PURE__ */ new Map([
      ["-X", "request"],
      ["--request", "request"],
      ["--url", "url"],
      ["-H", "header"],
      ["--header", "header"],
      ["-d", "data"],
      ["--data", "data"],
      ["--data-raw", "raw"],
      ["--data-binary", "binary"],
      ["--data-urlencode", "urlencode"],
      ["--json", "json"],
      ["-A", "agent"],
      ["--user-agent", "agent"],
      ["-e", "referer"],
      ["--referer", "referer"],
      ["-b", "cookie"],
      ["--cookie", "cookie"],
      ["-u", "user"],
      ["--user", "user"]
    ]);
    var FLAGS = /* @__PURE__ */ new Map([
      ["-G", "get"],
      ["--get", "get"],
      ["-I", "head"],
      ["--head", "head"],
      ["-g", "globoff"],
      ["--globoff", "globoff"]
    ]);
    var CLIENT_OPTIONS = /* @__PURE__ */ new Set([
      "-L",
      "--location",
      "-k",
      "--insecure",
      "-s",
      "--silent",
      "-S",
      "--show-error",
      "-v",
      "--verbose",
      "-i",
      "--include",
      "-f",
      "--fail",
      "--fail-with-body",
      "--compressed",
      "--no-progress-meter",
      "--progress-bar"
    ]);
    var encode = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    function urlencoded(value) {
      const equal = value.indexOf("=");
      if (equal >= 0) return (equal ? `${value.slice(0, equal)}=` : "") + encode(value.slice(equal + 1));
      check(!value.includes("@"), "\u4E0D\u652F\u6301 --data-urlencode \u6587\u4EF6\u5F15\u7528\uFF0C\u672A\u8BFB\u53D6\u4EFB\u4F55\u6587\u4EF6");
      return encode(value);
    }
    function parseCurl(tokens, warnings, shell) {
      check(/^curl(?:\.exe)?$/i.test(tokens[0] || ""), "\u8F93\u5165\u5FC5\u987B\u662F\u5355\u6761 curl \u6216 curl.exe \u547D\u4EE4\uFF0C\u4E0D\u80FD\u5305\u542B\u542F\u52A8\u5668\u6216\u811A\u672C");
      const headers = [], parts = [];
      let url, method, bodyPresent = false, get = false, head = false, globoff = false, json = false;
      let agent, referer, cookie, user;
      const setUrl = (value) => {
        check(url === void 0, "\u4E0D\u652F\u6301\u591A\u4E2A URL \u6216\u591A\u4E2A\u8BF7\u6C42");
        url = value;
      };
      const apply = (name, value) => {
        const flag = FLAGS.get(name);
        if (flag) {
          if (flag === "get") get = true;
          if (flag === "head") head = true;
          if (flag === "globoff") globoff = true;
          return;
        }
        if (CLIENT_OPTIONS.has(name)) {
          warnings.push("\u5DF2\u7565\u53BB\u5BA2\u6237\u7AEF\u9009\u9879\uFF08\u91CD\u5B9A\u5411\u3001TLS \u6821\u9A8C\u3001\u538B\u7F29\u3001\u65E5\u5FD7\u6216\u8F93\u51FA\u63A7\u5236\uFF09\uFF1B\u8F6C\u6362\u7ED3\u679C\u4E0D\u8FD8\u539F\u8FD9\u4E9B\u884C\u4E3A\u3002");
          return;
        }
        const option = VALUE_OPTIONS.get(name);
        check(option, "\u5305\u542B\u4E0D\u652F\u6301\u7684 cURL \u53C2\u6570\uFF1B\u6587\u4EF6\u3001\u914D\u7F6E\u3001\u591A\u8BF7\u6C42\u53CA\u5176\u4ED6\u8BED\u4E49\u4E0D\u4F1A\u88AB\u9759\u9ED8\u5FFD\u7565");
        check(value !== void 0, "cURL \u53C2\u6570\u7F3A\u5C11\u5FC5\u9700\u7684\u503C");
        switch (option) {
          case "url":
            setUrl(value);
            break;
          case "request":
            check(TOKEN.test(value), "HTTP \u65B9\u6CD5\u5305\u542B\u65E0\u6548\u5B57\u7B26");
            method = value;
            break;
          case "header":
            check(!value.startsWith("@"), "\u4E0D\u652F\u6301\u8BF7\u6C42\u5934\u6587\u4EF6\u5F15\u7528\uFF0C\u672A\u8BFB\u53D6\u4EFB\u4F55\u6587\u4EF6");
            headers.push(headerPair(value, true));
            break;
          case "agent":
            check(value !== "", "\u4E0D\u652F\u6301\u7A7A User-Agent \u7684\u9ED8\u8BA4\u8BF7\u6C42\u5934\u5220\u9664\u8BED\u4E49");
            agent = value;
            break;
          case "referer":
            check(value !== "" && !value.endsWith(";auto"), "\u4E0D\u652F\u6301\u7A7A Referer \u6216\u81EA\u52A8 Referer \u8BED\u4E49");
            referer = value;
            break;
          case "cookie":
            check(cookie === void 0, "\u4E0D\u652F\u6301\u591A\u4E2A --cookie \u53C2\u6570\uFF0C\u8BF7\u5408\u5E76\u4E3A\u76F4\u63A5 Cookie \u5B57\u7B26\u4E32");
            check(value.includes("=") && !value.startsWith("@"), "Cookie \u4EC5\u652F\u6301\u76F4\u63A5 name=value \u5B57\u7B26\u4E32\uFF0C\u4E0D\u652F\u6301\u6587\u4EF6\u8BFB\u53D6");
            cookie = value;
            break;
          case "user":
            check(value.includes(":"), "Basic \u8BA4\u8BC1\u5FC5\u987B\u63D0\u4F9B user:pass\uFF0C\u4E0D\u652F\u6301\u4EA4\u4E92\u5F0F\u5BC6\u7801\u8F93\u5165");
            user = value;
            break;
          default: {
            check(option === "raw" || option === "urlencode" || !value.startsWith("@"), "\u4E0D\u652F\u6301 @ \u6587\u4EF6\u6216\u6807\u51C6\u8F93\u5165\u8BFB\u53D6\uFF0C\u672A\u8BFB\u53D6\u4EFB\u4F55\u6587\u4EF6");
            const data = option === "urlencode" ? urlencoded(value) : value;
            if (bodyPresent && option !== "json") parts.push("&");
            parts.push(data);
            bodyPresent = true;
            if (option === "json") json = true;
          }
        }
      };
      let positional = false;
      for (let i = 1; i < tokens.length; i++) {
        const token = tokens[i];
        if (!positional && token === "--") {
          positional = true;
          continue;
        }
        if (positional || !token.startsWith("-")) {
          setUrl(token);
          continue;
        }
        if (token.startsWith("--")) {
          const equal = token.indexOf("=");
          const name = equal < 0 ? token : token.slice(0, equal);
          check(name !== "--next", "\u4E0D\u652F\u6301 --next \u6216\u591A\u4E2A\u8BF7\u6C42");
          check(equal < 0 || VALUE_OPTIONS.has(name), "\u6B64 cURL \u53C2\u6570\u4E0D\u652F\u6301\u7B49\u53F7\u8D4B\u503C");
          apply(name, equal >= 0 ? token.slice(equal + 1) : VALUE_OPTIONS.has(name) ? tokens[++i] : void 0);
        } else {
          check(token.length > 1, "\u4E0D\u652F\u6301\u6807\u51C6\u8F93\u5165\u6216\u7A7A\u9009\u9879");
          for (let j = 1; j < token.length; j++) {
            const name = `-${token[j]}`;
            if (VALUE_OPTIONS.has(name)) {
              apply(name, token.slice(j + 1) || tokens[++i]);
              break;
            }
            apply(name);
          }
        }
      }
      check(url !== void 0, "cURL \u547D\u4EE4\u7F3A\u5C11 URL");
      validateUrl(url);
      const withoutIpv6 = url.replace(/^(https?:\/\/(?:[^/?#@]*@)?)\[[\da-f:.%]+\]/i, "$1ipv6");
      check(globoff || !/[{}\[\]]/.test(withoutIpv6), "\u4E0D\u652F\u6301 cURL URL \u901A\u914D\u5C55\u5F00\uFF0C\u8BF7\u6DFB\u52A0 --globoff \u4F7F\u7528\u5B57\u9762\u91CF URL");
      check(!head || !bodyPresent || get, "--head \u4E0E\u8BF7\u6C42\u4F53\u4E0D\u80FD\u7EC4\u5408\uFF1B\u53EA\u6709 --get \u53EF\u5C06\u6570\u636E\u79FB\u5165\u67E5\u8BE2\u53C2\u6570");
      check(!head || !method || method === "HEAD", "\u4E0D\u652F\u6301 --head \u4E0E\u4E0D\u540C\u81EA\u5B9A\u4E49\u65B9\u6CD5\u7EC4\u5408");
      const addDefault = (name, value) => {
        if (value !== void 0 && !headers.some(([key]) => key.toLowerCase() === name.toLowerCase())) headers.push(headerPair(`${name}: ${value}`));
      };
      addDefault("User-Agent", agent);
      addDefault("Referer", referer);
      addDefault("Cookie", cookie);
      if (user !== void 0) {
        addDefault("Authorization", `Basic ${Buffer.from(user, "utf8").toString("base64")}`);
        warnings.push("\u5DF2\u5C06\u663E\u5F0F\u51ED\u636E\u8F6C\u6362\u4E3A Basic Authorization\uFF1B\u7ED3\u679C\u542B\u654F\u611F\u4FE1\u606F\uFF0C\u8BF7\u52FF\u516C\u5F00\u5206\u4EAB\u3002");
      }
      if (json) {
        addDefault("Content-Type", "application/json");
        addDefault("Accept", "application/json");
      } else if (bodyPresent && !get) addDefault("Content-Type", "application/x-www-form-urlencoded");
      method ||= head ? "HEAD" : get || !bodyPresent ? "GET" : "POST";
      let body = parts.join("");
      if (get && bodyPresent) {
        check(!body.includes("#"), "--get \u7684\u539F\u59CB\u6570\u636E\u5305\u542B\u7247\u6BB5\u5206\u9694\u7B26\uFF0C\u8BF7\u4F7F\u7528 --data-urlencode \u660E\u786E\u7F16\u7801");
        if (body) {
          const hash = url.indexOf("#");
          const base = hash < 0 ? url : url.slice(0, hash);
          const fragment = hash < 0 ? "" : url.slice(hash);
          url = base + (base.includes("?") ? base.endsWith("?") ? "" : "&" : "?") + body + fragment;
        }
        body = "";
        bodyPresent = false;
        warnings.push("--get \u6570\u636E\u5DF2\u6309\u539F\u59CB\u6587\u672C\u8FFD\u52A0\u81F3 URL\uFF1B\u5982\u542B\u7A7A\u767D\u6216\u975E URL \u5B57\u7B26\uFF0C\u8BF7\u4F7F\u7528 --data-urlencode\u3002");
      }
      check(method !== "HEAD" || !bodyPresent, "HEAD \u8BF7\u6C42\u4F53\u65E0\u6CD5\u65E0\u635F\u8F6C\u6362\u4E3A --head\uFF0C\u8BF7\u79FB\u9664\u8BF7\u6C42\u4F53\u6216\u9009\u62E9\u5176\u4ED6\u65B9\u6CD5");
      if (method === "HEAD" && !head) warnings.push("HEAD \u65B9\u6CD5\u5BFC\u51FA\u65F6\u4F7F\u7528 --head\uFF0C\u540C\u65F6\u505C\u6B62\u8BFB\u53D6\u54CD\u5E94\u4F53\u3002");
      if (shell === "powershell") warnings.push("PowerShell \u6309 7.3+ \u6807\u51C6\u539F\u751F\u547D\u4EE4\u53C2\u6570\u4F20\u9012\u89E3\u6790\uFF1B\u4E0D\u4FDD\u8BC1 5.1 / Legacy \u6A21\u5F0F\u7684\u5185\u5D4C\u5F15\u53F7\u8BED\u4E49\u3002");
      if (shell === "cmd") warnings.push("CMD \u6309\u4EA4\u4E92\u7EC8\u7AEF\u4E14\u5173\u95ED\u5EF6\u8FDF\u5C55\u5F00\u7684\u8BED\u4E49\u89E3\u6790\uFF0C\u4E0D\u652F\u6301\u6279\u5904\u7406\u6587\u4EF6\u8BED\u4E49\u3002");
      return finish(method, url, headers, body, bodyPresent, "curl", warnings, shell);
    }
    function parseHttp(source) {
      check(!/\{\{/.test(source), "\u4E0D\u652F\u6301 HTTP Client \u53D8\u91CF\u6216\u6A21\u677F\u5C55\u5F00");
      const lines = [];
      const pattern = /([^\r\n]*)(\r\n|\r|\n|$)/g;
      let match;
      while ((match = pattern.exec(source)) && match[0]) {
        check(lines.length < MAX_TOKENS, "HTTP \u6587\u672C\u884C\u6570\u8FC7\u591A\uFF08\u6700\u591A 8192 \u884C\uFF09");
        lines.push({ text: match[1], start: match.index, end: pattern.lastIndex });
      }
      const comment = (line) => /^\s*(?:#|\/\/)/.test(line) && !requestLine.test(line);
      const requestLine = /^([!#$%&'*+.^_`|~\da-z-]+)[ \t]+(https?:\/\/\S+)(?:[ \t]+HTTP\/1\.1)?[ \t]*$/i;
      let i = 0;
      while (i < lines.length && (!lines[i].text.trim() || comment(lines[i].text))) i++;
      check(i < lines.length, "HTTP \u6587\u672C\u7F3A\u5C11\u8BF7\u6C42\u884C");
      const first = requestLine.exec(lines[i].text);
      check(first, "HTTP \u8BF7\u6C42\u884C\u5FC5\u987B\u4E3A METHOD absoluteURL\uFF0C\u53EF\u9009 HTTP/1.1");
      const [, method, url] = first;
      check(!["GRAPHQL", "GRPC", "WEBSOCKET"].includes(method.toUpperCase()), "\u4E0D\u652F\u6301 HTTP Client \u7684 GraphQL\u3001gRPC \u6216 WebSocket \u4E13\u7528\u8BF7\u6C42\u8BED\u4E49\uFF0C\u8BF7\u4F7F\u7528\u666E\u901A HTTP \u8BF7\u6C42");
      const headers = [], warnings = [];
      let bodyStart = source.length, bodyEnd = source.length, bodyPresent = false, separated = false;
      for (i++; i < lines.length; i++) {
        const line = lines[i];
        check(!requestLine.test(line.text), "\u4E0D\u652F\u6301\u591A\u4E2A HTTP \u8BF7\u6C42");
        if (/^\s*###/.test(line.text)) {
          if (!separated) bodyEnd = line.start;
          separated = true;
          continue;
        }
        if (separated) {
          check(!line.text.trim() || comment(line.text), "\u4E0D\u652F\u6301\u591A\u4E2A HTTP \u8BF7\u6C42\u6216\u8BF7\u6C42\u5206\u9694\u7B26\u540E\u7684\u5185\u5BB9");
          continue;
        }
        check(!/^\s*(?:<(?:\s|[{@./~\\]|[a-z]:)|>|\{%|%\})/i.test(line.text), "\u4E0D\u652F\u6301 HTTP Client \u811A\u672C\u3001\u54CD\u5E94\u5904\u7406\u6216\u6587\u4EF6\u5F15\u7528\uFF0C\u672A\u8BFB\u53D6\u4EFB\u4F55\u6587\u4EF6");
        if (bodyPresent) continue;
        if (line.text === "") {
          bodyPresent = true;
          bodyStart = line.end;
          continue;
        }
        if (comment(line.text)) {
          warnings.push("HTTP Client \u6CE8\u91CA\u6216\u5143\u6570\u636E\u5DF2\u7565\u53BB\u3002");
          continue;
        }
        check(!/^[ \t]/.test(line.text), "\u4E0D\u652F\u6301\u6298\u53E0\u8BF7\u6C42\u5934\u6216\u7F29\u8FDB\u8868\u8FBE\u5F0F");
        const pair = headerPair(line.text);
        check(!/^(?:proxy-)?authorization$/i.test(pair[0]) || !/^Basic[ \t]+\S+[ \t]+\S+/i.test(pair[1]), "\u4E0D\u652F\u6301 HTTP Client \u7684 Basic \u7528\u6237\u540D\u5BC6\u7801\u7B80\u5199\uFF0C\u8BF7\u5148\u63D0\u4F9B Base64 \u7F16\u7801\u7684 Basic \u8BA4\u8BC1\u5934");
        headers.push(pair);
      }
      const body = bodyPresent ? source.slice(bodyStart, Math.max(bodyStart, bodyEnd)) : "";
      if (bodyPresent && body === "") {
        if (method === "HEAD") {
          bodyPresent = false;
          warnings.push("HEAD \u540E\u7684\u7A7A\u767D\u5206\u9694\u884C\u6309\u65E0\u8BF7\u6C42\u4F53\u5904\u7406\u3002");
        } else warnings.push("HTTP \u7A7A\u884C\u65E0\u6CD5\u533A\u5206\u65E0\u8BF7\u6C42\u4F53\u548C\u663E\u5F0F\u7A7A\u8BF7\u6C42\u4F53\uFF0C\u5DF2\u6309 bodyPresent=true \u4FDD\u7559\u3002");
      }
      return finish(method, url, headers, body, bodyPresent, "http", warnings);
    }
    function parseRequest(p) {
      check(p && typeof p === "object" && !Array.isArray(p), "\u5BFC\u5165\u53C2\u6570\u5FC5\u987B\u662F\u5BF9\u8C61");
      check(typeof p.text === "string", "\u5BFC\u5165\u6587\u672C\u5FC5\u987B\u662F\u5B57\u7B26\u4E32");
      check(Buffer.byteLength(p.text, "utf8") <= MAX_BYTES, "\u5BFC\u5165\u6587\u672C\u8FC7\u957F\uFF08\u6700\u591A 1 MiB\uFF09");
      check(!p.text.includes("\0"), "\u5BFC\u5165\u6587\u672C\u4E0D\u80FD\u5305\u542B NUL \u5B57\u7B26");
      check(Buffer.from(p.text, "utf8").toString("utf8") === p.text, "\u5BFC\u5165\u6587\u672C\u5305\u542B\u65E0\u6548 Unicode \u5B57\u7B26");
      check(p.text.trim(), "\u5BFC\u5165\u6587\u672C\u4E0D\u80FD\u4E3A\u7A7A");
      const format = p.inputFormat === void 0 ? "auto" : p.inputFormat;
      const shell = p.inputShell === void 0 ? "auto" : p.inputShell;
      check(["auto", "curl", "http"].includes(format), "\u8F93\u5165\u683C\u5F0F\u4EC5\u652F\u6301 auto\u3001curl\u3001http");
      check(["auto", "bash", "powershell", "cmd"].includes(shell), "\u8F93\u5165\u7EC8\u7AEF\u4EC5\u652F\u6301 auto\u3001bash\u3001powershell\u3001cmd");
      const source = p.text.replace(/^\uFEFF/, "");
      const command = source.replace(/^(?:[ \t]*(?:#[^\r\n]*)?(?:\r\n|\r|\n))+/, "").trim();
      const detected = format === "auto" ? /^curl(?:\.exe)?(?:\s|$)/i.test(command) ? "curl" : "http" : format;
      if (detected === "http") return parseHttp(source);
      const result = tokenize(command, shell, source);
      return parseCurl(result.tokens, result.warnings, result.shell);
    }
    module2.exports = { parseRequest };
  }
});

// src/devdesk/cron.cjs
var require_cron = __commonJS({
  "src/devdesk/cron.cjs"(exports2, module2) {
    "use strict";
    var DAY = 864e5;
    var HOUR = 36e5;
    var MAX_OFFSET = 26 * HOUR;
    var MIN_YEAR = 1970;
    var MAX_YEAR = 2199;
    var SEARCH_YEARS = 12;
    var MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
    var WEEKDAYS = "SUN MON TUE WED THU FRI SAT".split(" ");
    var WEEK_ZH = ["\u661F\u671F\u65E5", "\u661F\u671F\u4E00", "\u661F\u671F\u4E8C", "\u661F\u671F\u4E09", "\u661F\u671F\u56DB", "\u661F\u671F\u4E94", "\u661F\u671F\u516D"];
    var pad = (n) => String(n).padStart(2, "0");
    var fail = (message) => {
      throw new Error(message);
    };
    var daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
    var weekday = (year, month, day) => new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    function parseStart(value) {
      if (value === void 0) return Date.now();
      if (typeof value !== "string" || value.length > 40) fail("\u8D77\u59CB\u65F6\u95F4\u5FC5\u987B\u662F\u5E26 Z \u6216\u65F6\u533A\u504F\u79FB\u7684 ISO \u65E5\u671F\u65F6\u95F4\u5B57\u7B26\u4E32\u3002");
      const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
      if (!m) fail("\u8D77\u59CB\u65F6\u95F4\u683C\u5F0F\u65E0\u6548\uFF0C\u8BF7\u4F7F\u7528 ISO \u683C\u5F0F\uFF0C\u4F8B\u5982 2026-01-01T00:00:00Z\uFF1B\u5FC5\u987B\u5305\u542B\u79D2\u548C\u65F6\u533A\u3002");
      const [, y, mo, d, h, mi, s, , zone] = m;
      if (+mo < 1 || +mo > 12 || +d < 1 || +d > daysInMonth(+y, +mo) || +h > 23 || +mi > 59 || +s > 59) fail("\u8D77\u59CB\u65F6\u95F4\u5305\u542B\u4E0D\u5B58\u5728\u7684\u65E5\u671F\u6216\u65F6\u95F4\u3002");
      if (zone !== "Z" && (+zone.slice(1, 3) > 14 || +zone.slice(4) > 59 || +zone.slice(1, 3) === 14 && +zone.slice(4) !== 0)) fail("\u8D77\u59CB\u65F6\u95F4\u7684\u65F6\u533A\u504F\u79FB\u5FC5\u987B\u5728 \xB114:00 \u4EE5\u5185\u3002");
      const time = Date.parse(value);
      if (!Number.isFinite(time)) fail("\u8D77\u59CB\u65F6\u95F4\u65E0\u6548\u3002");
      return time;
    }
    function numberToken(token, spec) {
      const names = spec.key === "month" ? MONTHS : spec.key === "dow" ? WEEKDAYS : [];
      const named = names.indexOf(token);
      const n = named >= 0 ? named + (spec.key === "month" || spec.quartz ? 1 : 0) : /^\d{1,4}$/.test(token) ? Number(token) : NaN;
      if (!Number.isInteger(n) || n < spec.min || n > spec.max) fail(`${spec.label}\u5B57\u6BB5\u300C${token}\u300D\u65E0\u6548\uFF0C\u5141\u8BB8 ${spec.min}\u2013${spec.max}${names.length ? " \u6216\u82F1\u6587\u4E09\u5B57\u6BCD\u540D\u79F0" : ""}\uFF1B\u4E0D\u652F\u6301\u7684 L/W/# \u7EC4\u5408\u3001\u5B8F\u3001\u73AF\u7ED5\u8303\u56F4\u4F1A\u88AB\u62D2\u7EDD\u3002`);
      return n;
    }
    function parseField(raw, spec, dialect) {
      const base = { ...spec, expression: raw, star: raw.startsWith("*"), unspecified: raw === "?" };
      if (raw === "?") {
        if (dialect === "linux" || !["dom", "dow"].includes(spec.key)) fail("\u300C?\u300D\u4EC5\u5141\u8BB8\u5728 Spring / Quartz \u7684\u65E5\u6216\u661F\u671F\u5B57\u6BB5\u5355\u72EC\u4F7F\u7528\u3002");
        return { ...base, any: true, description: "\u4E0D\u6307\u5B9A\uFF08\u4E0D\u9650\u5236\u6B64\u5B57\u6BB5\uFF09" };
      }
      if (raw.includes("?")) fail("\u300C?\u300D\u5FC5\u987B\u5355\u72EC\u5360\u636E\u65E5\u6216\u661F\u671F\u5B57\u6BB5\uFF0C\u4E0D\u80FD\u7528\u4E8E\u5217\u8868\u3001\u8303\u56F4\u6216\u6B65\u957F\u3002");
      if (dialect === "spring" && ["dom", "dow"].includes(spec.key) && /[LW#]/.test(raw.replace(/SUN|MON|TUE|WED|THU|FRI|SAT/g, ""))) fail("\u672C\u5DE5\u5177\u4E0D\u652F\u6301 Spring \u7684 L\u3001W\u3001# \u7279\u6B8A\u8BED\u4E49\uFF0C\u8BF7\u4F7F\u7528\u666E\u901A\u65E5/\u661F\u671F\u5B57\u6BB5\uFF1B\u4E0D\u8981\u76F4\u63A5\u5957\u7528 Quartz \u89C4\u5219\u3002");
      if (dialect === "quartz" && spec.key === "dom") {
        if (raw === "L") return { ...base, special: "last", description: "\u6BCF\u6708\u6700\u540E\u4E00\u5929\uFF08L\uFF09" };
        if (raw === "LW") return { ...base, special: "lastWeekday", description: "\u6BCF\u6708\u6700\u540E\u4E00\u4E2A\u5468\u4E00\u81F3\u5468\u4E94\uFF08LW\uFF1B\u4E0D\u8003\u8651\u6CD5\u5B9A\u8282\u5047\u65E5\uFF09" };
        const m = /^(\d{1,2})W$/.exec(raw);
        if (m) {
          const day = numberToken(m[1], spec);
          return { ...base, special: "nearestWeekday", day, description: `\u5F53\u6708 ${day} \u65E5\u6700\u8FD1\u7684\u5468\u4E00\u81F3\u5468\u4E94\uFF08\u4E0D\u8DE8\u6708\uFF1B\u8BE5\u65E5\u671F\u4E0D\u5B58\u5728\u5219\u8DF3\u8FC7\uFF1B\u4E0D\u8003\u8651\u6CD5\u5B9A\u8282\u5047\u65E5\uFF09` };
        }
      }
      if (dialect === "quartz" && spec.key === "dow") {
        if (raw === "L") return { ...base, values: [6], description: "\u6BCF\u5468\u661F\u671F\u516D\uFF08Quartz \u661F\u671F\u5B57\u6BB5\u5355\u72EC L \u7B49\u540C 7\uFF09" };
        const m = /^(\d{1,2}|[A-Z]{3})(?:#([1-5])|(L))$/.exec(raw);
        if (m) {
          const day = numberToken(m[1], spec) - 1;
          return { ...base, special: m[3] ? "lastDow" : "nthDow", day, nth: m[2] ? +m[2] : void 0, description: m[3] ? `\u6BCF\u6708\u6700\u540E\u4E00\u4E2A${WEEK_ZH[day]}` : `\u6BCF\u6708\u7B2C ${m[2]} \u4E2A${WEEK_ZH[day]}\uFF08\u4E0D\u5B58\u5728\u5219\u8DF3\u8FC7\uFF09` };
        }
      }
      const pieces = raw.split(",");
      if (pieces.length > 64) fail(`${spec.label}\u5B57\u6BB5\u5217\u8868\u6700\u591A\u5141\u8BB8 64 \u9879\u3002`);
      const set = /* @__PURE__ */ new Set();
      for (const piece of pieces) {
        const parts = piece.split("/");
        if (parts.length > 2 || !parts[0]) fail(`${spec.label}\u5B57\u6BB5\u8BED\u6CD5\u65E0\u6548\uFF1B\u6B65\u957F\u683C\u5F0F\u4E3A */n\u3001\u8D77\u70B9/n \u6216 \u8D77\u70B9-\u7EC8\u70B9/n\u3002`);
        let step = 1;
        if (parts.length === 2) {
          if (!/^\d{1,4}$/.test(parts[1])) fail(`${spec.label}\u5B57\u6BB5\u6B65\u957F\u5FC5\u987B\u662F\u6B63\u6574\u6570\u3002`);
          step = +parts[1];
          if (step < 1 || step > spec.max - spec.min + 1) fail(`${spec.label}\u5B57\u6BB5\u6B65\u957F\u5FC5\u987B\u5728 1\u2013${spec.max - spec.min + 1} \u4E4B\u95F4\u3002`);
        }
        let low, high;
        if (parts[0] === "*") {
          low = spec.min;
          high = spec.max;
        } else {
          const range = parts[0].split("-");
          if (range.length > 2 || range.some((v) => !v)) fail(`${spec.label}\u5B57\u6BB5\u8303\u56F4\u65E0\u6548\uFF1B\u4E0D\u652F\u6301 L-n \u7B49\u6269\u5C55\u3002`);
          low = numberToken(range[0], spec);
          high = range.length === 2 ? numberToken(range[1], spec) : parts.length === 2 ? spec.max : low;
          if (low > high) fail(`${spec.label}\u5B57\u6BB5\u8303\u56F4\u5FC5\u987B\u4ECE\u5C0F\u5230\u5927\uFF0C\u4E0D\u652F\u6301\u8DE8\u8FB9\u754C\u73AF\u7ED5\u8303\u56F4\u3002`);
        }
        for (let n = low; n <= high; n += step) set.add(spec.key === "dow" ? spec.quartz ? n - 1 : n % 7 : n);
      }
      const values = [...set].sort((a, b) => a - b);
      const display = spec.key === "dow" ? values.map((n) => WEEK_ZH[n]).join("\u3001") : values.join("\u3001");
      return { ...base, values, description: raw === "*" ? `\u4EFB\u610F${spec.label}${spec.key === "dow" ? "\uFF08\u661F\u671F\u65E5\u5230\u661F\u671F\u516D\uFF09" : ""}` : `\u5141\u8BB8\uFF1A${display}${raw.includes("/") ? "\uFF1B\u6B65\u957F\u5728\u672C\u5B57\u6BB5\u8303\u56F4\u5185\u91CD\u65B0\u8BA1\u6570\uFF0C\u4E0D\u662F\u56FA\u5B9A\u7ECF\u8FC7\u65F6\u957F" : ""}` };
    }
    function dayMatches(field, year, month, day) {
      if (field.any) return true;
      const last = daysInMonth(year, month);
      const dow = weekday(year, month, day);
      switch (field.special) {
        case "last":
          return day === last;
        case "lastWeekday": {
          const w = weekday(year, month, last);
          return day === last - (w === 6 ? 1 : w === 0 ? 2 : 0);
        }
        case "nearestWeekday": {
          if (field.day > last) return false;
          const w = weekday(year, month, field.day);
          const target = field.day + (w === 6 ? field.day === 1 ? 2 : -1 : w === 0 ? field.day === last ? -2 : 1 : 0);
          return day === target;
        }
        case "lastDow":
          return dow === field.day && day + 7 > last;
        case "nthDow":
          return dow === field.day && Math.floor((day - 1) / 7) + 1 === field.nth;
        default:
          return field.values.includes(field.key === "dom" ? day : dow);
      }
    }
    function lowerBound(values, n) {
      let lo = 0, hi = values.length;
      while (lo < hi) {
        const mid = lo + hi >>> 1;
        if (values[mid] < n) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }
    function nextSecond(minimum, hours, minutes, seconds) {
      const min = Math.max(0, Math.ceil(minimum));
      if (min >= 86400) return null;
      const h0 = Math.floor(min / 3600), m0 = Math.floor(min % 3600 / 60), s0 = min % 60;
      for (let h = lowerBound(hours, h0); h < hours.length; h++) {
        const hour = hours[h];
        for (let m = lowerBound(minutes, hour === h0 ? m0 : 0); m < minutes.length; m++) {
          const minute = minutes[m];
          const s = lowerBound(seconds, hour === h0 && minute === m0 ? s0 : 0);
          if (s < seconds.length) return hour * 3600 + minute * 60 + seconds[s];
        }
      }
      return null;
    }
    function localOffset(time) {
      const d = new Date(time);
      return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()) - time;
    }
    function localSegments(wallDay) {
      const from = wallDay - MAX_OFFSET, until = wallDay + DAY + MAX_OFFSET;
      const segments = [];
      let start = from, cursor = from, offset = localOffset(from);
      while (cursor < until) {
        const end = Math.min(cursor + HOUR, until);
        const newOffset = localOffset(end);
        if (newOffset !== offset) {
          let lo = cursor, hi = end;
          while (hi - lo > 1) {
            const mid = Math.floor((lo + hi) / 2);
            if (localOffset(mid) === offset) lo = mid;
            else hi = mid;
          }
          segments.push({ start, end: hi, offset });
          start = hi;
          offset = newOffset;
        }
        cursor = end;
      }
      segments.push({ start, end: until, offset });
      return segments;
    }
    function nextTimes(fields, dialect, timezone, start, until, count) {
      const f = Object.fromEntries(fields.map((field) => [field.key, field]));
      const startDay = new Date(start - (timezone === "local" ? MAX_OFFSET : 0));
      const endDay = new Date(until + (timezone === "local" ? MAX_OFFSET : 0));
      let times = [];
      for (const year of f.year.values) {
        if (year < startDay.getUTCFullYear() || year > endDay.getUTCFullYear()) continue;
        for (const month of f.month.values) {
          const last = daysInMonth(year, month);
          for (let day = 1; day <= last; day++) {
            const wallDay = Date.UTC(year, month - 1, day);
            const earliest = wallDay - (timezone === "local" ? MAX_OFFSET : 0);
            const latest = wallDay + DAY + (timezone === "local" ? MAX_OFFSET : 0);
            if (latest <= start) continue;
            if (earliest > until || times.length === count && earliest > times[count - 1]) return times;
            const dom = dayMatches(f.dom, year, month, day), dow = dayMatches(f.dow, year, month, day);
            const matches = dialect === "linux" && !f.dom.star && !f.dow.star ? dom || dow : dom && dow;
            if (!matches) continue;
            const segments = timezone === "utc" ? [{ start: wallDay, end: wallDay + DAY, offset: 0 }] : localSegments(wallDay);
            const daily = [];
            for (const segment of segments) {
              const low = Math.max(start + 1, segment.start, wallDay - segment.offset);
              const high = Math.min(until + 1, segment.end, wallDay + DAY - segment.offset);
              let minimum = (low + segment.offset - wallDay) / 1e3;
              while (daily.length < count && low < high) {
                const second = nextSecond(minimum, f.hour.values, f.minute.values, f.second.values);
                if (second === null) break;
                const time = wallDay + second * 1e3 - segment.offset;
                if (time >= high) break;
                daily.push(time);
                minimum = second + 1;
              }
              if (daily.length === count) break;
            }
            if (daily.length) times = [.../* @__PURE__ */ new Set([...times, ...daily])].sort((a, b) => a - b).slice(0, count);
          }
        }
      }
      return times;
    }
    function formatTime(time, timezone) {
      const d = new Date(time);
      const get = (part) => d[`${timezone === "utc" ? "getUTC" : "get"}${part}`]();
      const offset = timezone === "utc" ? 0 : localOffset(time) / 1e3;
      const abs = Math.abs(offset);
      const suffix = offset === 0 ? "Z" : `${offset < 0 ? "-" : "+"}${pad(Math.floor(abs / 3600))}:${pad(Math.floor(abs % 3600 / 60))}${abs % 60 ? `:${pad(abs % 60)}` : ""}`;
      return { iso: d.toISOString(), timestamp: time, time: `${get("FullYear")}-${pad(get("Month") + 1)}-${pad(get("Date"))} ${pad(get("Hours"))}:${pad(get("Minutes"))}:${pad(get("Seconds"))}${suffix}`, weekday: WEEK_ZH[get("Day")] };
    }
    function cron(p) {
      if (!p || typeof p !== "object" || Array.isArray(p)) fail("Cron \u53C2\u6570\u5FC5\u987B\u662F\u5BF9\u8C61\u3002");
      const { dialect, timezone } = p;
      if (!["linux", "spring", "quartz"].includes(dialect)) fail("Cron \u65B9\u8A00\u53EA\u80FD\u662F linux\u3001spring \u6216 quartz\u3002");
      if (!["local", "utc"].includes(timezone)) fail("\u65F6\u533A\u53EA\u80FD\u662F local \u6216 utc\u3002");
      if (typeof p.expression !== "string" || !p.expression.trim() || p.expression.length > 1024) fail("Cron \u8868\u8FBE\u5F0F\u5FC5\u987B\u662F\u975E\u7A7A\u6587\u672C\uFF0C\u4E14\u4E0D\u8D85\u8FC7 1024 \u5B57\u7B26\u3002");
      const count = p.count === void 0 ? 10 : p.count;
      if (!Number.isInteger(count) || count < 1 || count > 100) fail("\u7ED3\u679C\u6570\u91CF\u5FC5\u987B\u662F 1\u2013100 \u7684\u6574\u6570\u3002");
      const start = parseStart(p.start);
      if (start < Date.UTC(MIN_YEAR, 0, 1) || start >= Date.UTC(MAX_YEAR + 1, 0, 1)) fail(`\u8D77\u59CB\u65F6\u95F4\u5FC5\u987B\u5728 ${MIN_YEAR}\u2013${MAX_YEAR} \u5E74\uFF08UTC\uFF09\u5185\u3002`);
      const raw = p.expression.trim().toUpperCase().split(/\s+/);
      if (dialect === "linux" ? raw.length !== 5 : dialect === "spring" ? raw.length !== 6 : ![6, 7].includes(raw.length)) fail(`${dialect === "linux" ? "Linux \u8981\u6C42 5 \u5B57\u6BB5\uFF1A\u5206 \u65F6 \u65E5 \u6708 \u5468" : dialect === "spring" ? "Spring \u8981\u6C42 6 \u5B57\u6BB5\uFF1A\u79D2 \u5206 \u65F6 \u65E5 \u6708 \u5468" : "Quartz \u8981\u6C42 6 \u6216 7 \u5B57\u6BB5\uFF1A\u79D2 \u5206 \u65F6 \u65E5 \u6708 \u5468 [\u5E74]"}\uFF1B\u4E0D\u63A5\u53D7\u547D\u4EE4\u6216\u5B8F\u3002`);
      if (raw.some((v) => v.length > 256)) fail("\u5355\u4E2A Cron \u5B57\u6BB5\u4E0D\u80FD\u8D85\u8FC7 256 \u5B57\u7B26\u3002");
      const normalized = raw.join(" ");
      const suppliedYear = raw.length === 7;
      if (dialect === "linux") raw.unshift("0");
      if (raw.length === 6) raw.push("*");
      const specs = [
        ["second", "\u79D2", 0, 59],
        ["minute", "\u5206\u949F", 0, 59],
        ["hour", "\u5C0F\u65F6", 0, 23],
        ["dom", "\u65E5", 1, 31],
        ["month", "\u6708", 1, 12],
        ["dow", "\u661F\u671F", dialect === "quartz" ? 1 : 0, 7],
        ["year", "\u5E74", MIN_YEAR, MAX_YEAR]
      ];
      const fields = specs.map(([key, label, min, max], i) => parseField(raw[i], { key, label, min, max, quartz: dialect === "quartz" }, dialect));
      if (dialect === "quartz" && Number(fields[3].unspecified) + Number(fields[5].unspecified) !== 1) fail("Quartz \u7684\u65E5\u4E0E\u661F\u671F\u5B57\u6BB5\u5FC5\u987B\u6070\u597D\u6709\u4E00\u65B9\u4E3A\u300C?\u300D\uFF0C\u53E6\u4E00\u65B9\u4E0D\u80FD\u4E3A\u300C?\u300D\u3002");
      const d = new Date(start);
      const until = Math.min(Date.UTC(d.getUTCFullYear() + SEARCH_YEARS, d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()), Date.UTC(MAX_YEAR + 1, 0, 1) - 1);
      const warnings = [
        dialect === "linux" ? "Linux\uFF1A\u661F\u671F 0/7 \u5747\u4E3A\u661F\u671F\u65E5\u3002\u65E5\u4E0E\u661F\u671F\u5747\u975E\u661F\u53F7\u5F00\u5934\u65F6\u53D6 OR\uFF1B\u4EFB\u4E00\u4EE5 * \u5F00\u5934\uFF08\u542B */n\uFF09\u65F6\u53D6 AND\uFF08Vixie/Cronie \u89C4\u5219\uFF09\u3002\u79D2\u56FA\u5B9A\u4E3A 0\u3002" : dialect === "spring" ? "Spring\uFF1A\u661F\u671F 0/7 \u5747\u4E3A\u661F\u671F\u65E5\uFF1B\u65E5\u4E0E\u661F\u671F\u53D6 AND\u3002? \u7B49\u540C\u4E0D\u9650\u5236\u3002\u672C\u5DE5\u5177\u4E0D\u652F\u6301 Spring \u7684 L\u3001W\u3001# \u7279\u6B8A\u8BED\u4E49\u3002" : "Quartz\uFF1A\u661F\u671F 1=\u661F\u671F\u65E5\u30017=\u661F\u671F\u516D\uFF1B\u65E5\u4E0E\u661F\u671F\u6070\u597D\u4E00\u65B9\u4E3A ?\u3002\u5E74\u4EFD\u652F\u6301 1970\u20132199\u3002\u7279\u6B8A\u8BED\u6CD5\u4EC5\u652F\u6301\u65E5 L\u3001LW\u3001nW\uFF0C\u5468 day#n\u3001dayL\u3001\u5355\u72EC L\uFF1B\u4E0D\u652F\u6301\u7279\u6B8A\u9879\u5217\u8868\u6216 L-n \u7B49\u6269\u5C55\u3002",
        "\u6B65\u957F\u53EA\u5728\u6240\u5C5E\u5B57\u6BB5\u5185\u5FAA\u73AF\uFF0C\u4E0D\u8868\u793A\u56FA\u5B9A\u7ECF\u8FC7\u7684\u65F6\u95F4\u95F4\u9694\u3002\u4EC5\u89E3\u6790\u8868\u8FBE\u5F0F\uFF0C\u4E0D\u521B\u5EFA\u6216\u6267\u884C\u5B9A\u65F6\u4EFB\u52A1\u3002",
        timezone === "local" ? "\u672C\u5730\u65F6\u533A\u53D6\u8FD0\u884C\u8FDB\u7A0B\u7684\u7CFB\u7EDF\u65F6\u533A\u53CA\u5176\u65F6\u533A\u6570\u636E\u5E93\uFF1A\u590F\u4EE4\u65F6\u8DF3\u8FC7\u4E0D\u5B58\u5728\u7684\u5899\u4E0A\u65F6\u95F4\uFF1B\u56DE\u62E8\u91CD\u590D\u65F6\u95F4\u6309\u5B9E\u9645\u65F6\u95F4\u5148\u540E\u5206\u522B\u5217\u51FA\uFF08\u4E0D\u540C\u8C03\u5EA6\u5668\u53EF\u80FD\u53EA\u89E6\u53D1\u4E00\u6B21\uFF09\u3002" : "UTC \u8DEF\u5F84\u4E0D\u53D7\u7CFB\u7EDF\u672C\u5730\u65F6\u533A\u53CA\u590F\u4EE4\u65F6\u5F71\u54CD\u3002",
        `\u6700\u591A\u641C\u7D22\u672A\u6765 ${SEARCH_YEARS} \u5E74\uFF0C\u4E14\u4E0D\u8D85\u8FC7 ${MAX_YEAR} \u5E74\uFF0C\u622A\u6B62 ${new Date(until).toISOString()}\uFF1B\u65E0\u7ED3\u679C\u4E0D\u4EE3\u8868\u6B64\u540E\u6C38\u4E0D\u89E6\u53D1\u3002`
      ];
      const next = nextTimes(fields, dialect, timezone, start, until, count).map((t) => formatTime(t, timezone));
      const complete = next.length === count;
      const message = complete ? `\u5DF2\u627E\u5230 ${next.length} \u6761\u4E25\u683C\u665A\u4E8E\u8D77\u59CB\u65F6\u95F4\u7684\u8FD0\u884C\u65F6\u95F4\u3002` : next.length ? `\u641C\u7D22\u7A97\u53E3\u5185\u4EC5\u627E\u5230 ${next.length}/${count} \u6761\u8FD0\u884C\u65F6\u95F4\uFF1B\u5DF2\u5230\u641C\u7D22\u4E0A\u9650\u3002` : "\u641C\u7D22\u7A97\u53E3\u5185\u6CA1\u6709\u5339\u914D\u7684\u8FD0\u884C\u65F6\u95F4\uFF1A\u53EF\u80FD\u662F\u4E0D\u5B58\u5728\u7684\u65E5\u671F\u3001\u5DF2\u8FC7\u671F\u7684\u5E74\u4EFD\u6216\u8D85\u51FA\u641C\u7D22\u4E0A\u9650\u3002";
      if (!complete) warnings.push(message);
      const explained = fields.filter((f) => (f.key !== "second" || dialect !== "linux") && (f.key !== "year" || suppliedYear)).map(({ key, label, expression, description }) => ({ key, label, expression, description }));
      const zoneName = timezone === "utc" ? "UTC" : Intl.DateTimeFormat().resolvedOptions().timeZone || "\u7CFB\u7EDF\u672C\u5730\u65F6\u533A";
      const output = [
        `Cron\uFF1A${normalized}`,
        `\u65B9\u8A00\uFF1A${dialect}\uFF1B\u65F6\u533A\uFF1A${zoneName}`,
        `\u8D77\u59CB\u65F6\u95F4\uFF08\u4E0D\u5305\u542B\uFF09\uFF1A${new Date(start).toISOString()}`,
        "",
        "\u5B57\u6BB5\u89E3\u91CA\uFF1A",
        ...explained.map((f) => `${f.label} [${f.expression}]\uFF1A${f.description}`),
        "",
        message,
        ...next.map((item, i) => `${i + 1}. ${item.time} ${item.weekday} | ISO\uFF1A${item.iso}`),
        "",
        "\u8BF4\u660E\u4E0E\u8B66\u544A\uFF1A",
        ...warnings.map((w) => `- ${w}`)
      ].join("\n");
      return { expression: normalized, dialect, timezone, zoneName, start: new Date(start).toISOString(), count, fields: explained, warnings, next, complete, message, search: { until: new Date(until).toISOString(), maxYears: SEARCH_YEARS }, output };
    }
    module2.exports = { cron };
  }
});

// src/devdesk/sql-tools.cjs
var require_sql_tools = __commonJS({
  "src/devdesk/sql-tools.cjs"(exports2, module2) {
    "use strict";
    var MAX_BYTES = 1024 * 1024;
    var MAX_TOKENS = 1e5;
    var MAX_OUTPUT_BYTES = 4 * MAX_BYTES;
    var SPACE = /[ \t\r\n\f\v]/;
    var WORD_START = /[A-Za-z_\u0080-\uffff]/;
    var WORD_PART = /[A-Za-z0-9_$\u0080-\uffff]/;
    var DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
    var CLAUSES = /* @__PURE__ */ new Set(["SELECT", "FROM", "WHERE", "HAVING", "LIMIT", "OFFSET", "RETURNING", "VALUES", "SET", "UNION", "EXCEPT", "INTERSECT"]);
    var SQL_NOTICE = "\u4EC5\u6574\u7406 SQL \u6587\u672C\uFF0C\u4E0D\u6267\u884C\u3001\u4E0D\u6821\u9A8C\u8BED\u6CD5\uFF0C\u4E5F\u4E0D\u8FDB\u884C AST \u6216\u8BED\u4E49\u91CD\u5199\uFF1B\u8BF7\u4EBA\u5DE5\u590D\u6838\u3002";
    function choice(value, fallback, choices, label) {
      const selected = value === void 0 ? fallback : value;
      if (!choices.includes(selected)) throw new Error(`${label}\u4E0D\u652F\u6301\uFF0C\u8BF7\u9009\u62E9\uFF1A${choices.join(" / ")}`);
      return selected;
    }
    function flag(value, fallback, label) {
      if (value === void 0) return fallback;
      if (typeof value !== "boolean") throw new Error(`${label}\u5FC5\u987B\u662F\u5E03\u5C14\u503C`);
      return value;
    }
    function textValue(value, label, limit = MAX_BYTES) {
      if (typeof value !== "string") throw new Error(`${label}\u5FC5\u987B\u662F\u5B57\u7B26\u4E32`);
      if (Buffer.byteLength(value, "utf8") > limit) throw new Error(`${label}\u4E0D\u80FD\u8D85\u8FC7 ${limit / MAX_BYTES} MiB`);
      return value;
    }
    function lines(text) {
      return text === "" ? [] : text.split(/\r\n|\r|\n/);
    }
    function checkedJoin(parts, separator = "") {
      let bytes = 0;
      const separatorBytes = Buffer.byteLength(separator);
      for (let i = 0; i < parts.length; i++) {
        bytes += Buffer.byteLength(parts[i]) + (i ? separatorBytes : 0);
        if (bytes > MAX_OUTPUT_BYTES) throw new Error("SQL \u8F93\u51FA\u4E0D\u80FD\u8D85\u8FC7 4 MiB\uFF0C\u8BF7\u51CF\u5C11\u8F93\u5165\u6216\u53C2\u6570\u91CD\u590D\u6B21\u6570");
      }
      return parts.join(separator);
    }
    function tokenize(text, dialect) {
      const tokens = [];
      const pg = dialect === "postgresql";
      const dollar = /\$(?:[A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/y;
      const numeric = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
      let i = 0;
      function push(type, start) {
        if (tokens.length >= MAX_TOKENS) throw new Error("SQL \u8D85\u8FC7 100000 \u4E2A\u8BCD\u6CD5 token\uFF0C\u8BF7\u7F29\u5C0F\u8F93\u5165");
        tokens.push({ type, text: text.slice(start, i), start, end: i });
      }
      while (i < text.length) {
        const start = i, ch = text[i];
        if (ch === "\0") throw new Error("SQL \u4E2D\u4E0D\u80FD\u5305\u542B NUL \u5B57\u7B26");
        if (SPACE.test(ch)) {
          while (i < text.length && SPACE.test(text[i])) i++;
          push("space", start);
          continue;
        }
        if (text.startsWith("--", i) && (pg || i + 2 === text.length || /[\x00-\x20\x7f]/.test(text[i + 2])) || !pg && ch === "#") {
          while (i < text.length && text[i] !== "\r" && text[i] !== "\n") i++;
          push("lineComment", start);
          continue;
        }
        if (text.startsWith("/*", i)) {
          i += 2;
          let depth = 1;
          while (i < text.length && depth) {
            if (pg && text.startsWith("/*", i)) {
              depth++;
              i += 2;
            } else if (text.startsWith("*/", i)) {
              depth--;
              i += 2;
            } else i++;
          }
          if (depth) throw new Error("SQL \u5757\u6CE8\u91CA\u672A\u95ED\u5408");
          push("blockComment", start);
          continue;
        }
        if (pg && ch === "$") {
          dollar.lastIndex = i;
          const match = dollar.exec(text);
          if (match) {
            const end = text.indexOf(match[0], i + match[0].length);
            if (end < 0) throw new Error("PostgreSQL dollar-quote \u5B57\u7B26\u4E32\u672A\u95ED\u5408");
            i = end + match[0].length;
            push("quoted", start);
            continue;
          }
          if (/\d/.test(text[i + 1] || "")) {
            i += 2;
            while (i < text.length && /\d/.test(text[i])) i++;
            push("parameter", start);
            continue;
          }
        }
        let quote = ch, prefix = 0, escapes = !pg && (ch === "'" || ch === '"');
        if (pg && /[eE]/.test(ch) && text[i + 1] === "'") {
          quote = "'";
          prefix = 1;
          escapes = true;
        } else if (pg && /[bBxX]/.test(ch) && text[i + 1] === "'") {
          quote = "'";
          prefix = 1;
        } else if (pg && /[uU]/.test(ch) && text[i + 1] === "&" && (text[i + 2] === "'" || text[i + 2] === '"')) {
          quote = text[i + 2];
          prefix = 2;
        }
        if (pg && quote === "'" && prefix === 0) {
          let previous = tokens.length - 1, newline = false;
          while (previous >= 0 && ["space", "lineComment", "blockComment"].includes(tokens[previous].type)) {
            newline ||= /[\r\n]/.test(tokens[previous].text);
            previous--;
          }
          if (newline && tokens[previous]?.escapeString) escapes = true;
        }
        if (quote === "'" || quote === '"' || !pg && quote === "`") {
          i += prefix + 1;
          let closed = false;
          while (i < text.length) {
            if (escapes && text[i] === "\\") {
              i += Math.min(2, text.length - i);
              continue;
            }
            if (text[i] === quote) {
              if (text[i + 1] === quote) {
                i += 2;
                continue;
              }
              i++;
              closed = true;
              break;
            }
            i++;
          }
          if (!closed) throw new Error("SQL \u5B57\u7B26\u4E32\u6216\u5F15\u53F7\u6807\u8BC6\u7B26\u672A\u95ED\u5408\uFF0C\u8BF7\u68C0\u67E5\u6240\u9009\u65B9\u8A00\u4E0E\u8F6C\u4E49\u8BBE\u7F6E");
          push("quoted", start);
          tokens.at(-1).escapeString = pg && quote === "'" && escapes;
          continue;
        }
        if (WORD_START.test(ch) || !pg && ch === "$") {
          i++;
          while (i < text.length && WORD_PART.test(text[i])) i++;
          push("word", start);
          continue;
        }
        if (/\d/.test(ch) || ch === "." && /\d/.test(text[i + 1] || "")) {
          numeric.lastIndex = i;
          const match = numeric.exec(text);
          i += match[0].length;
          push("number", start);
          continue;
        }
        i++;
        push(!pg && ch === "?" ? "parameter" : "symbol", start);
      }
      return tokens;
    }
    function layout(tokens, mode) {
      const significant = [], gaps = [];
      let gap = "";
      for (const token of tokens) {
        if (token.type === "space") gap += token.text;
        else {
          significant.push(token);
          gaps.push(gap);
          gap = "";
        }
      }
      const pieces = [];
      let depth = 0;
      for (let i = 0; i < significant.length; i++) {
        const token = significant[i], previous = significant[i - 1];
        const word = token.type === "word" ? token.text.toUpperCase() : "";
        const nextWord = significant[i + 1]?.type === "word" ? significant[i + 1].text.toUpperCase() : "";
        const originalGap = gaps[i];
        let separator = i && originalGap ? /[\r\n]/.test(originalGap) ? "\n" : " " : "";
        if (previous?.type === "lineComment") separator = "\n";
        if (mode === "format") {
          if (token.type === "symbol" && token.text === ")") depth = Math.max(0, depth - 1);
          const clause = CLAUSES.has(word) || (word === "GROUP" || word === "ORDER") && nextWord === "BY" || word === "JOIN" || ["LEFT", "RIGHT", "INNER", "OUTER", "CROSS", "FULL"].includes(word) && ["JOIN", "OUTER"].includes(nextWord);
          const joinContinuation = word === "JOIN" && ["LEFT", "RIGHT", "INNER", "OUTER", "CROSS", "FULL"].includes(previous?.text.toUpperCase());
          const comma = previous?.type === "symbol" && previous.text === "," && depth === 0;
          const terminator = previous?.type === "symbol" && previous.text === ";";
          if (i && (comma || terminator || originalGap && clause && !joinContinuation)) separator = "\n";
          if (separator === "\n") {
            const extra = clause || terminator ? 0 : 1;
            separator += "  ".repeat(Math.min(depth + extra, 16));
          }
          if (token.type === "symbol" && token.text === "(") depth++;
        }
        pieces.push(separator, token.text);
      }
      if (significant.at(-1)?.type === "lineComment" && /[\r\n]/.test(gap)) pieces.push("\n");
      return checkedJoin(pieces);
    }
    function sqlString(value, dialect) {
      if (dialect === "postgresql") {
        if (value.includes("\0")) throw new Error("PostgreSQL \u5B57\u7B26\u4E32\u53C2\u6570\u4E0D\u652F\u6301 NUL \u5B57\u7B26");
        return "E'" + value.replace(/\\/g, "\\\\").replace(/'/g, "''").replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\t/g, "\\t").replace(/\u0008/g, "\\b") + "'";
      }
      const controls = { "\0": "\\0", "\b": "\\b", "\n": "\\n", "\r": "\\r", "	": "\\t", "": "\\Z" };
      return "'" + value.replace(/\\/g, "\\\\").replace(/'/g, "''").replace(/[\0\b\n\r\t\x1a]/g, (c) => controls[c]) + "'";
    }
    function literal(value, dialect) {
      if (value === null) return "NULL";
      if (typeof value === "string") return sqlString(value, dialect);
      if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
      if (typeof value === "number") {
        if (!Number.isFinite(value)) throw new Error("\u53C2\u6570\u6570\u5B57\u5FC5\u987B\u6709\u9650\uFF0C\u4E0D\u80FD\u662F NaN \u6216 Infinity");
        if (Number.isInteger(value) && !Number.isSafeInteger(value)) throw new Error("JSON \u6574\u6570\u53C2\u6570\u8D85\u8FC7\u5B89\u5168\u6574\u6570\u8303\u56F4\uFF1B\u8BF7\u7528\u5B57\u7B26\u4E32\u4F20\u9012\uFF0C\u907F\u514D\u7CBE\u5EA6\u635F\u5931");
        return Object.is(value, -0) ? "-0" : String(value);
      }
      throw new Error("\u53C2\u6570\u53EA\u652F\u6301 null\u3001\u5E03\u5C14\u503C\u3001\u6709\u9650\u6570\u5B57\u548C\u5B57\u7B26\u4E32\uFF1B\u4E0D\u652F\u6301\u5BF9\u8C61\u6216\u5D4C\u5957\u6570\u7EC4");
    }
    function restoreParameters(text, tokens, p, dialect) {
      const json = textValue(p.parameters === void 0 ? "[]" : p.parameters, "\u53C2\u6570 JSON");
      let values;
      try {
        values = JSON.parse(json);
      } catch {
        throw new Error("\u53C2\u6570\u5FC5\u987B\u662F\u5408\u6CD5\u7684 JSON \u6570\u7EC4");
      }
      if (!Array.isArray(values)) throw new Error("\u53C2\u6570\u5FC5\u987B\u662F JSON \u6570\u7EC4");
      if (values.length > MAX_TOKENS) throw new Error("\u53C2\u6570\u6570\u91CF\u4E0D\u80FD\u8D85\u8FC7 100000");
      const literals = values.map((value) => literal(value, dialect));
      const placeholders = tokens.filter((t) => t.type === "parameter");
      if (dialect === "postgresql" && tokens.some((t) => t.type === "symbol" && t.text === "?")) {
        throw new Error("PostgreSQL \u7684 ? \u53EF\u80FD\u662F JSON/\u81EA\u5B9A\u4E49\u8FD0\u7B97\u7B26\uFF0C\u4E0D\u80FD\u5B89\u5168\u8FD8\u539F\uFF1B\u672C\u6A21\u5F0F\u4EC5\u652F\u6301 $1\u3001$2 \u7B49\u5360\u4F4D\u7B26");
      }
      if (dialect === "mysql" && tokens.some((t) => t.type === "blockComment" && /^\/\*(?:!|M!)/i.test(t.text))) {
        throw new Error("MySQL \u53EF\u6267\u884C\u6CE8\u91CA\u53EF\u80FD\u5305\u542B\u6709\u6548\u53C2\u6570\uFF0C\u65E0\u6CD5\u5B89\u5168\u8FD8\u539F\uFF1B\u8BF7\u79FB\u9664\u53EF\u6267\u884C\u6CE8\u91CA\u540E\u518D\u8C03\u8BD5\uFF08\u683C\u5F0F\u5316/\u538B\u7F29\u4F1A\u539F\u6837\u4FDD\u7559\uFF09");
      }
      let indexes;
      if (dialect === "mysql") {
        if (placeholders.length !== values.length) throw new Error(`\u53C2\u6570\u6570\u91CF\u4E0D\u5339\u914D\uFF1ASQL \u6709 ${placeholders.length} \u4E2A ?\uFF0CJSON \u6709 ${values.length} \u9879`);
        indexes = placeholders.map((_, index) => index);
      } else {
        indexes = placeholders.map((t) => {
          if (!/^\$[1-9]\d*$/.test(t.text)) throw new Error("PostgreSQL \u53C2\u6570\u7F16\u53F7\u5FC5\u987B\u4ECE $1 \u5F00\u59CB\uFF0C\u4E0D\u5141\u8BB8 $0 \u6216\u524D\u5BFC\u96F6");
          const n = Number(t.text.slice(1));
          if (!Number.isSafeInteger(n) || n > values.length) throw new Error("PostgreSQL \u53C2\u6570\u7F16\u53F7\u8D85\u8FC7 JSON \u6570\u7EC4\u957F\u5EA6\uFF0C\u53C2\u6570\u6570\u91CF\u4E0D\u5339\u914D");
          return n - 1;
        });
        if (new Set(indexes).size !== values.length) throw new Error("PostgreSQL \u53C2\u6570\u6570\u91CF\u4E0D\u5339\u914D\uFF1A\u7F16\u53F7\u987B\u8FDE\u7EED\u8986\u76D6 JSON \u6570\u7EC4\uFF0C\u53EF\u91CD\u590D\u5F15\u7528\uFF0C\u4F46\u4E0D\u80FD\u8DF3\u53F7\u6216\u591A\u4F20");
      }
      const pieces = [];
      let previous = 0, bytes = 0;
      const append = (chunk) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > MAX_OUTPUT_BYTES) throw new Error("\u53C2\u6570\u8FD8\u539F\u8F93\u51FA\u4E0D\u80FD\u8D85\u8FC7 4 MiB");
        pieces.push(chunk);
      };
      placeholders.forEach((token, index) => {
        const before = text[token.start - 1] || "", after = text[token.end] || "";
        if (before && (WORD_PART.test(before) || /['"`?$]/.test(before)) || after && (WORD_PART.test(after) || /['"`?$]/.test(after))) {
          throw new Error("\u5360\u4F4D\u7B26\u4E0E\u6807\u8BC6\u7B26\u3001\u5F15\u53F7\u6216\u5176\u4ED6\u5360\u4F4D\u7B26\u7D27\u90BB\uFF0C\u65E0\u6CD5\u5B89\u5168\u8FD8\u539F\uFF1B\u8BF7\u4F7F\u7528\u72EC\u7ACB\u7684\u503C\u5360\u4F4D\u7B26");
        }
        append(text.slice(previous, token.start));
        append(`(${literals[indexes[index]]})`);
        previous = token.end;
      });
      append(text.slice(previous));
      return { output: pieces.join(""), parameterCount: values.length, replacements: placeholders.length };
    }
    function sql(p = {}) {
      if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error("SQL \u53C2\u6570\u5FC5\u987B\u662F\u5BF9\u8C61");
      const mode = choice(p.mode, "format", ["format", "minify", "in", "parameters"], "SQL \u6A21\u5F0F");
      const dialect = choice(p.dialect, "mysql", ["mysql", "postgresql"], "SQL \u65B9\u8A00\uFF08\u4EC5\u652F\u6301 MySQL / PostgreSQL\uFF09");
      const text = textValue(p.text === void 0 ? "" : p.text, "SQL / IN \u8F93\u5165");
      const warnings = [SQL_NOTICE, dialect === "mysql" ? "MySQL \u6309\u9ED8\u8BA4\u53CD\u659C\u6760\u8F6C\u4E49\u53CA\u975E ANSI_QUOTES \u6A21\u5F0F\u5904\u7406\uFF1B\u4E0D\u652F\u6301 NO_BACKSLASH_ESCAPES \u6216\u5BA2\u6237\u7AEF DELIMITER \u6307\u4EE4\u3002" : "PostgreSQL \u666E\u901A\u5B57\u7B26\u4E32\u6309 standard_conforming_strings=on \u5904\u7406\uFF1B\u652F\u6301 E \u5B57\u7B26\u4E32\u3001dollar-quote \u548C\u5D4C\u5957\u5757\u6CE8\u91CA\u3002"];
      let result;
      if (mode === "in") {
        const valueType = choice(p.valueType, "string", ["string", "number"], "IN \u503C\u7C7B\u578B");
        const outputStyle = choice(p.outputStyle, "in", ["in", "list"], "IN \u8F93\u51FA\u6837\u5F0F");
        const trim = flag(p.trim, true, "\u53BB\u9996\u5C3E\u7A7A\u767D"), removeEmpty = flag(p.removeEmpty, true, "\u53BB\u7A7A\u884C"), dedupe = flag(p.dedupe, false, "\u53BB\u91CD");
        let values = lines(text);
        if (values.length > MAX_TOKENS) throw new Error("IN \u8F93\u5165\u4E0D\u80FD\u8D85\u8FC7 100000 \u884C");
        if (trim) values = values.map((v) => v.trim());
        if (removeEmpty) values = values.filter((v) => v.trim() !== "");
        if (dedupe) values = [...new Set(values)];
        if (!values.length) throw new Error("IN \u8F93\u5165\u4E3A\u7A7A\u6216\u5904\u7406\u540E\u6CA1\u6709\u503C\uFF0C\u4E0D\u4F1A\u751F\u6210 IN()");
        const items = values.map((value, index) => {
          if (valueType === "string") return sqlString(value, dialect);
          if (!DECIMAL.test(value)) throw new Error(`IN \u7B2C ${index + 1} \u9879\u4E0D\u662F\u4E25\u683C\u5341\u8FDB\u5236\u6570\u5B57\uFF08\u652F\u6301\u6B63\u8D1F\u53F7\u3001\u5C0F\u6570\u3001\u79D1\u5B66\u8BA1\u6570\uFF1B\u4E0D\u652F\u6301\u7A7A\u767D\u3001\u5341\u516D\u8FDB\u5236\u3001NaN \u6216\u8868\u8FBE\u5F0F\uFF09`);
          return value;
        });
        const list = checkedJoin(items, ", ");
        result = { output: checkedJoin(outputStyle === "in" ? ["IN(", list, ")"] : [list]), itemCount: values.length };
        warnings.push("IN \u6570\u5B57\u4FDD\u7559\u539F\u59CB\u5341\u8FDB\u5236\u6587\u672C\uFF0C\u4E0D\u8F6C\u4E3A JS Number\uFF1B\u5B57\u7B26\u4E32\u6309\u6240\u9009\u65B9\u8A00\u8F6C\u4E49\u3002\u53BB\u91CD\u6309\u5904\u7406\u540E\u7684\u6587\u672C\u7CBE\u786E\u5339\u914D\u3002");
      } else {
        const tokens = tokenize(text, dialect);
        if (mode === "parameters") {
          result = restoreParameters(text, tokens, p, dialect);
          warnings.push("\u53C2\u6570\u8FD8\u539F\u4EC5\u4F9B\u8C03\u8BD5\uFF0C\u4E0D\u662F\u53EF\u6267\u884C\u8BED\u53E5\u6216\u5B89\u5168\u7ED1\u5B9A\u7684\u66FF\u4EE3\u54C1\u3002\u66FF\u6362\u503C\u52A0\u62EC\u53F7\u4EE5\u4FDD\u7559\u8BCD\u6CD5\u8FB9\u754C\uFF1BJSON \u5C0F\u6570\u53D7 JS Number \u7CBE\u5EA6\u9650\u5236\uFF0C\u6574\u6570\u987B\u5728\u5B89\u5168\u8303\u56F4\u5185\u3002");
        } else result = { output: layout(tokens, mode) };
        result.tokenCount = tokens.length;
      }
      return { ...result, originalLines: lines(text).length, resultLines: lines(result.output).length, inputBytes: Buffer.byteLength(text), outputBytes: Buffer.byteLength(result.output), warnings };
    }
    module2.exports = { sql };
  }
});

// src/devdesk/text-tools.cjs
var require_text_tools = __commonJS({
  "src/devdesk/text-tools.cjs"(exports2, module2) {
    "use strict";
    var MAX_BYTES = 1024 * 1024;
    var MAX_ITEMS = 1e5;
    var MAX_OUTPUT_BYTES = 4 * MAX_BYTES;
    var DECIMAL = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d{1,6}))?$/;
    var IDENTIFIER = new RegExp("^\\p{L}[\\p{L}\\p{M}\\p{Nd}]*(?:[_-][\\p{L}\\p{Nd}][\\p{L}\\p{M}\\p{Nd}]*)*$", "u");
    function choice(value, fallback, choices, label) {
      const selected = value === void 0 ? fallback : value;
      if (!choices.includes(selected)) throw new Error(`${label}\u4E0D\u652F\u6301\uFF0C\u8BF7\u9009\u62E9\uFF1A${choices.join(" / ")}`);
      return selected;
    }
    function flag(value, fallback, label) {
      if (value === void 0) return fallback;
      if (typeof value !== "boolean") throw new Error(`${label}\u5FC5\u987B\u662F\u5E03\u5C14\u503C`);
      return value;
    }
    function textValue(value, label, limit = MAX_BYTES) {
      if (typeof value !== "string") throw new Error(`${label}\u5FC5\u987B\u662F\u5B57\u7B26\u4E32`);
      if (Buffer.byteLength(value) > limit) throw new Error(`${label}\u8D85\u8FC7\u5927\u5C0F\u9650\u5236\uFF08${limit} \u5B57\u8282\uFF09`);
      return value;
    }
    function lines(text) {
      return text === "" ? [] : text.split(/\r\n|\r|\n/);
    }
    function decodeSeparator(text, enabled) {
      if (!enabled) return text;
      const escapes = { n: "\n", r: "\r", t: "	", "\\": "\\" };
      let output = "";
      for (let i = 0; i < text.length; i++) {
        if (text[i] !== "\\") {
          output += text[i];
          continue;
        }
        const next = text[++i];
        if (!Object.hasOwn(escapes, next)) throw new Error("\u5206\u9694\u7B26\u53EA\u652F\u6301 \\n\u3001\\r\u3001\\t\u3001\\\\ \u8F6C\u4E49\uFF1B\u5176\u4ED6\u53CD\u659C\u6760\u8BF7\u5173\u95ED\u89E3\u7801\u6216\u5199\u6210 \\\\");
        output += escapes[next];
      }
      return output;
    }
    function joined(items, separator) {
      let size = 0;
      const gap = Buffer.byteLength(separator);
      for (let i = 0; i < items.length; i++) {
        size += Buffer.byteLength(items[i]) + (i ? gap : 0);
        if (size > MAX_OUTPUT_BYTES) throw new Error("\u6279\u5904\u7406\u8F93\u51FA\u4E0D\u80FD\u8D85\u8FC7 4 MiB\uFF0C\u8BF7\u51CF\u5C11\u5185\u5BB9\u3001\u5206\u9694\u7B26\u6216\u524D\u540E\u7F00");
      }
      return items.join(separator);
    }
    function decimalKey(value, index) {
      const m = DECIMAL.exec(value);
      if (!m) throw new Error(`\u7B2C ${index + 1} \u9879\u4E0D\u662F\u4E25\u683C\u5341\u8FDB\u5236\u6570\u5B57\uFF1A\u652F\u6301\u6B63\u8D1F\u53F7\u3001\u5C0F\u6570\u3001\u6700\u591A\u516D\u4F4D\u6307\u6570\uFF1B\u4E0D\u652F\u6301\u7A7A\u767D\u3001NaN\u3001Infinity\u3001\u5341\u516D\u8FDB\u5236\u6216\u8868\u8FBE\u5F0F`);
      const integer = m[2] || "", fraction = m[3] === void 0 ? m[4] || "" : m[3];
      const digits = (integer + fraction).replace(/^0+/, "").replace(/0+$/, "");
      if (!digits) return { sign: 0, order: 0, digits: "" };
      const nonzero = (integer + fraction).replace(/^0+/, "");
      return { sign: m[1] === "-" ? -1 : 1, order: nonzero.length + Number(m[5] || 0) - fraction.length, digits };
    }
    function compareDecimal(a, b) {
      if (a.sign !== b.sign) return a.sign - b.sign;
      if (!a.sign) return 0;
      if (a.order !== b.order) return (a.order < b.order ? -1 : 1) * a.sign;
      return (a.digits === b.digits ? 0 : a.digits < b.digits ? -1 : 1) * a.sign;
    }
    function identifierCase(value, style, index) {
      if (value === "") return "";
      if (!IDENTIFIER.test(value)) throw new Error(`\u7B2C ${index + 1} \u884C\u4E0D\u662F\u53D7\u652F\u6301\u7684\u6807\u8BC6\u7B26\uFF1A\u987B\u4EE5 Unicode \u5B57\u6BCD\u5F00\u5934\uFF0C\u4EC5\u542B\u5B57\u6BCD\u3001\u7EC4\u5408\u6807\u8BB0\u3001\u5341\u8FDB\u5236\u6570\u5B57\u53CA\u5355\u4E2A _ / - \u5206\u9694\uFF1B\u4E0D\u5904\u7406\u53E5\u5B50\u3001\u8DEF\u5F84\u3001\u7A7A\u683C\u3001\u524D\u540E\u7F00\u4E0B\u5212\u7EBF\u6216\u8FDE\u7EED\u5206\u9694\u7B26`);
      const words = value.replace(new RegExp("(\\p{Lu}\\p{M}*)(\\p{Lu}\\p{M}*\\p{Ll})", "gu"), "$1 $2").replace(new RegExp("([\\p{Ll}\\p{Nd}]\\p{M}*)(\\p{Lu})", "gu"), "$1 $2").split(/[_\- ]/).map((word) => word.toLowerCase());
      if (style === "snake") return words.join("_");
      if (style === "kebab") return words.join("-");
      return words.map((word, i) => i ? word.replace(/^./u, (ch) => ch.toUpperCase()) : word).join("");
    }
    function singleQuoted(value) {
      const escaped = value.replace(/[\\'\x00-\x1f\u2028\u2029\ud800-\udfff]/g, (ch) => {
        if (ch === "\\") return "\\\\";
        if (ch === "'") return "\\'";
        return `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`;
      });
      return `'${escaped}'`;
    }
    function textBatch(p = {}) {
      if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error("\u6587\u672C\u6279\u5904\u7406\u53C2\u6570\u5FC5\u987B\u662F\u5BF9\u8C61");
      const text = textValue(p.text === void 0 ? "" : p.text, "\u8F93\u5165\u6587\u672C");
      const mode = choice(p.mode, "dedupe", ["dedupe", "sort", "clean", "separator", "quote", "case"], "\u6587\u672C\u6A21\u5F0F");
      const trim = flag(p.trim, false, "\u53BB\u9996\u5C3E\u7A7A\u767D"), removeEmpty = flag(p.removeEmpty, false, "\u53BB\u7A7A\u9879");
      const warnings = [];
      let items, separator = "\n";
      if (mode === "separator") {
        const decode = flag(p.decodeEscapes, true, "\u5206\u9694\u7B26\u8F6C\u4E49\u89E3\u7801");
        const from = decodeSeparator(textValue(p.inputSeparator === void 0 ? "\\n" : p.inputSeparator, "\u8F93\u5165\u5206\u9694\u7B26", 1024), decode);
        separator = decodeSeparator(textValue(p.outputSeparator === void 0 ? ", " : p.outputSeparator, "\u8F93\u51FA\u5206\u9694\u7B26", 1024), decode);
        if (from === "") throw new Error("\u8F93\u5165\u5206\u9694\u7B26\u4E0D\u80FD\u4E3A\u7A7A\uFF1B\u6B64\u5DE5\u5177\u6309 literal \u5B57\u9762\u6587\u672C\u62C6\u5206\uFF0C\u4E0D\u4F7F\u7528\u6B63\u5219\u8868\u8FBE\u5F0F");
        items = text === "" ? [] : text.split(from);
        warnings.push("\u5206\u9694\u7B26\u6309 literal \u5B57\u9762\u6587\u672C\u5339\u914D\uFF0C\u4E0D\u662F\u6B63\u5219\uFF1B\u8F6C\u4E49\u89E3\u7801\u4EC5\u4F5C\u7528\u4E8E\u4E24\u4E2A\u5206\u9694\u7B26\uFF0C\u4E0D\u4F1A\u89E3\u7801\u6B63\u6587\u3002CRLF \u4E0E LF \u4E0D\u81EA\u52A8\u7B49\u540C\uFF1B\u53BB\u7A7A/trim \u4F5C\u7528\u4E8E\u62C6\u5206\u540E\u7684\u9879\u3002");
      } else {
        items = lines(text);
        warnings.push("\u6309 CRLF / LF / CR \u5206\u884C\uFF0C\u8F93\u51FA\u7EDF\u4E00\u4E3A LF\uFF1B\u672B\u5C3E\u6362\u884C\u8BA1\u4F5C\u4E00\u4E2A\u7A7A\u884C\uFF0C\u7A7A\u5B57\u7B26\u4E32\u8BA1 0 \u884C\u3002");
      }
      if (items.length > MAX_ITEMS) throw new Error("\u6587\u672C\u6279\u5904\u7406\u4E0D\u80FD\u8D85\u8FC7 100000 \u884C\u6216\u5206\u9694\u9879");
      const originalItems = items.length;
      if (trim) items = items.map((value) => value.trim());
      if (removeEmpty) items = items.filter((value) => value.trim() !== "");
      const removedEmpty = originalItems - items.length;
      let duplicatesRemoved = 0;
      if (mode === "dedupe") {
        const ignoreCase = flag(p.ignoreCase, false, "\u5FFD\u7565\u5927\u5C0F\u5199");
        const seen = /* @__PURE__ */ new Set();
        items = items.filter((value) => {
          const key = ignoreCase ? value.toLowerCase() : value;
          if (seen.has(key)) {
            duplicatesRemoved++;
            return false;
          }
          seen.add(key);
          return true;
        });
        warnings.push("\u7A33\u5B9A\u53BB\u91CD\uFF1A\u4FDD\u7559\u9996\u6B21\u51FA\u73B0\u7684\u6587\u672C\uFF1B\u5FFD\u7565\u5927\u5C0F\u5199\u4F7F\u7528 Unicode toLowerCase\uFF0C\u4E0D\u505A\u8BED\u8A00\u76F8\u5173\u6298\u53E0\u6216 NFC/NFKC \u5F52\u4E00\u5316\u3002");
      } else if (mode === "sort") {
        const sortType = choice(p.sortType, "lexical", ["lexical", "number"], "\u6392\u5E8F\u7C7B\u578B");
        const direction = choice(p.direction, "asc", ["asc", "desc"], "\u6392\u5E8F\u65B9\u5411");
        const factor = direction === "asc" ? 1 : -1;
        const rows = items.map((value, index) => ({ value, index, key: sortType === "number" ? decimalKey(value, index) : value }));
        rows.sort((a, b) => {
          const comparison = sortType === "number" ? compareDecimal(a.key, b.key) : a.key === b.key ? 0 : a.key < b.key ? -1 : 1;
          return comparison * factor || a.index - b.index;
        });
        items = rows.map((row) => row.value);
        warnings.push(sortType === "number" ? "\u6570\u5B57\u6309\u5341\u8FDB\u5236\u6587\u672C\u7CBE\u786E\u6BD4\u8F83\uFF08\u542B\u8D85\u51FA JS \u5B89\u5168\u6574\u6570\u8303\u56F4\u7684\u503C\uFF09\uFF0C\u4E0D\u4F1A\u8F6C\u4E3A\u6D6E\u70B9\u6570\uFF1B\u6307\u6570\u6700\u591A\u516D\u4F4D\uFF1B\u76F8\u7B49\u503C\u4FDD\u6301\u539F\u987A\u5E8F\u548C\u62FC\u5199\u3002" : "\u5B57\u5178\u6392\u5E8F\u6309 UTF-16 \u7801\u5143\u987A\u5E8F\u3001\u533A\u5206\u5927\u5C0F\u5199\uFF0C\u4E0D\u4F7F\u7528\u7CFB\u7EDF\u8BED\u8A00\u6216\u62FC\u97F3\u6392\u5E8F\u3002\u76F8\u540C\u503C\u7A33\u5B9A\u6392\u5E8F\u3002");
      } else if (mode === "quote") {
        const quote = choice(p.quote, "none", ["none", "single", "double"], "\u5F15\u53F7\u7C7B\u578B");
        const prefix = textValue(p.prefix === void 0 ? "" : p.prefix, "\u524D\u7F00", 1024);
        const suffix = textValue(p.suffix === void 0 ? "" : p.suffix, "\u540E\u7F00", 1024);
        if ((Buffer.byteLength(prefix) + Buffer.byteLength(suffix)) * items.length > MAX_OUTPUT_BYTES) throw new Error("\u524D\u540E\u7F00\u5BFC\u81F4\u8F93\u51FA\u8D85\u8FC7 4 MiB");
        items = items.map((value) => prefix + (quote === "double" ? JSON.stringify(value) : quote === "single" ? singleQuoted(value) : value) + suffix);
        warnings.push("\u524D\u540E\u7F00\u4E3A\u5B57\u9762\u6587\u672C\uFF0C\u653E\u5728\u5F15\u53F7\u5916\uFF1Bsingle \u4F7F\u7528 JS \u5355\u5F15\u53F7\u5B57\u7B26\u4E32\u8F6C\u4E49\uFF0Cdouble \u4F7F\u7528 JSON.stringify\uFF0C\u4E0D\u662F SQL \u6216 shell \u8F6C\u4E49\u3002\u4EC5\u751F\u6210\u6587\u672C\uFF0C\u4E0D\u6267\u884C\u3002");
      } else if (mode === "case") {
        const style = choice(p.caseStyle, "camel", ["camel", "snake", "kebab"], "\u6807\u8BC6\u7B26\u98CE\u683C");
        items = items.map((value, index) => identifierCase(value, style, index));
        warnings.push("\u53EA\u8F6C\u6362\u6574\u884C\u6807\u8BC6\u7B26\uFF0C\u62D2\u7EDD\u81EA\u7136\u8BED\u8A00\u53E5\u5B50\u3002XMLParser \u2192 xmlParser / xml_parser\uFF1B\u8FDE\u7EED\u5927\u5199\u7F29\u5199\u89C6\u4E3A\u8BCD\u5E76\u8F6C\u5C0F\u5199\uFF0C\u6570\u5B57\u5F52\u524D\u8BCD\uFF1BUnicode \u4F7F\u7528\u975E\u8BED\u8A00\u76F8\u5173\u5927\u5C0F\u5199\uFF0C\u4E0D\u97F3\u8BD1\u3001\u4E0D\u5F52\u4E00\u5316\uFF0C\u4E0D\u731C\u6D4B\u4E2D\u6587\u8BCD\u754C\u3002\u7A7A\u884C\u4FDD\u7559\u3002");
      }
      const output = joined(items, separator);
      return { output, originalLines: lines(text).length, resultLines: lines(output).length, originalItems, resultItems: items.length, removedEmpty, duplicatesRemoved, inputBytes: Buffer.byteLength(text), outputBytes: Buffer.byteLength(output), warnings };
    }
    module2.exports = { textBatch };
  }
});

// src/devdesk/structural-diff.cjs
var require_structural_diff = __commonJS({
  "src/devdesk/structural-diff.cjs"(exports2, module2) {
    "use strict";
    var YAML = require_dist();
    var LIMITS = Object.freeze({
      inputBytes: 5 * 1024 * 1024,
      depth: 64,
      nodes: 1e5,
      aliases: 100,
      changes: 1e3,
      outputBytes: 4 * 1024 * 1024,
      previewBytes: 512,
      pathBytes: 8192,
      numberChars: 4096,
      yamlTokens: 8e5
    });
    var fail = (code, message) => {
      throw Object.assign(new Error(message), { code });
    };
    var budget = () => {
      let nodes = 0;
      return (depth) => {
        if (depth > LIMITS.depth) fail("DEPTH_LIMIT", `\u7ED3\u6784\u6DF1\u5EA6\u8D85\u8FC7 ${LIMITS.depth} \u5C42\u3002`);
        if (++nodes > LIMITS.nodes) fail("NODE_LIMIT", `\u8282\u70B9\u6570\u8D85\u8FC7 ${LIMITS.nodes}\uFF08\u5305\u62EC\u5BF9\u8C61\u952E\u53CA\u5C55\u5F00\u7684\u522B\u540D\uFF09\u3002`);
      };
    };
    var ExactNumber = class {
      constructor(source) {
        if (source.length > LIMITS.numberChars) fail("NUMBER_LIMIT", `\u6570\u5B57\u8BCD\u6CD5\u957F\u5EA6\u8D85\u8FC7 ${LIMITS.numberChars}\u3002`);
        if (/^0[ox]/i.test(source)) source = BigInt(source).toString();
        const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(source);
        if (!match || !(match[2] || match[3])) fail("NUMBER_FORMAT", "\u4E0D\u652F\u6301\u975E\u6709\u9650\u6570\u6216\u6B64\u6570\u5B57\u683C\u5F0F\u3002");
        const [, sign, integer, fraction = "", exponent = "0"] = match;
        const digits = (integer + fraction).replace(/^0+/, "");
        const coefficient = digits.replace(/0+$/, "");
        this.key = coefficient ? `${sign === "-" ? "-" : ""}${coefficient}e${BigInt(exponent) - BigInt(fraction.length) + BigInt(digits.length - coefficient.length)}` : "0";
        this.text = `${sign === "-" ? "-" : ""}${integer.replace(/^0+/, "") || "0"}${match[3] === void 0 ? "" : `.${fraction || "0"}`}${match[4] === void 0 ? "" : `e${exponent}`}`;
      }
    };
    var typeOf = (value) => value instanceof ExactNumber ? "number" : value instanceof Map ? "object" : Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
    function parseJson(source) {
      let position = 0;
      const tick = budget();
      const number = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
      const invalid = () => fail("JSON_SYNTAX", `JSON \u8BED\u6CD5\u9519\u8BEF\uFF0C\u4F4D\u7F6E ${position}\u3002`);
      const space = () => {
        while (" 	\r\n".includes(source[position]) && position < source.length) position++;
      };
      const string = () => {
        const start = position++;
        while (position < source.length) {
          const char = source[position++];
          if (char === '"') {
            try {
              return JSON.parse(source.slice(start, position));
            } catch {
              invalid();
            }
          }
          if (char.charCodeAt(0) < 32) invalid();
          if (char === "\\") {
            const escape2 = source[position++];
            if (escape2 === "u") {
              if (!/^[0-9a-fA-F]{4}$/.test(source.slice(position, position + 4))) invalid();
              position += 4;
            } else if (!escape2 || !'"\\/bfnrt'.includes(escape2)) invalid();
          }
        }
        invalid();
      };
      const value = (depth) => {
        tick(depth);
        space();
        const char = source[position];
        if (char === '"') return string();
        if (char === "{" || char === "[") {
          position++;
          const object = char === "{", result2 = object ? /* @__PURE__ */ new Map() : [], close = object ? "}" : "]";
          space();
          if (source[position] === close) {
            position++;
            return result2;
          }
          while (true) {
            space();
            if (object) {
              tick(depth + 1);
              if (source[position] !== '"') invalid();
              const key = string();
              if (result2.has(key)) fail("DUPLICATE_KEY", `JSON \u542B\u91CD\u590D\u952E\uFF0C\u4F4D\u7F6E ${position}\u3002`);
              space();
              if (source[position++] !== ":") invalid();
              result2.set(key, value(depth + 1));
            } else result2.push(value(depth + 1));
            space();
            if (source[position] === close) {
              position++;
              return result2;
            }
            if (source[position++] !== ",") invalid();
          }
        }
        if (char === "-" || char >= "0" && char <= "9") {
          number.lastIndex = position;
          const match = number.exec(source);
          if (!match) invalid();
          position = number.lastIndex;
          return new ExactNumber(match[0]);
        }
        for (const [text, literal] of [["true", true], ["false", false], ["null", null]]) {
          if (source.startsWith(text, position)) {
            position += text.length;
            return literal;
          }
        }
        invalid();
      };
      const result = value(0);
      space();
      if (position !== source.length) invalid();
      return result;
    }
    var YAML_TAGS = /* @__PURE__ */ new Set(["str", "null", "bool", "int", "float", "map", "seq"]);
    function* safeYamlTokens(source) {
      const parser = new YAML.Parser();
      let count = 0, rawScalar = false, aliases = 0;
      for (const lexeme of new YAML.Lexer().lex(source)) {
        if (++count > LIMITS.yamlTokens) fail("NODE_LIMIT", "YAML \u8BCD\u6CD5\u8282\u70B9\u8D85\u8FC7\u5B89\u5168\u4E0A\u9650\u3002");
        const tokenType = rawScalar ? null : YAML.CST.tokenType(lexeme);
        rawScalar = !rawScalar && lexeme === YAML.CST.SCALAR;
        if (tokenType === "directive-line" && !/^%YAML[ \t]+1\.2(?:[ \t]|$)/.test(lexeme)) {
          fail("YAML_DIRECTIVE", "\u4EC5\u652F\u6301 YAML 1.2\uFF1B\u4E0D\u652F\u6301\u81EA\u5B9A\u4E49 TAG \u6307\u4EE4\u3002");
        }
        if (tokenType === "tag" && lexeme !== "!") {
          const name = lexeme.startsWith("!!") ? lexeme.slice(2) : /^!<tag:yaml.org,2002:([^>]+)>$/.exec(lexeme)?.[1];
          if (!YAML_TAGS.has(name)) fail("YAML_TAG", "\u4E0D\u652F\u6301\u81EA\u5B9A\u4E49\u6216\u975E JSON \u6570\u636E\u7C7B\u578B\u7684 YAML \u6807\u7B7E\u3002");
        }
        if (tokenType === "alias" && ++aliases > LIMITS.aliases) fail("ALIAS_LIMIT", `YAML \u522B\u540D\u6570\u91CF\u8D85\u8FC7 ${LIMITS.aliases}\u3002`);
        yield* parser.next(lexeme);
        if (parser.stack.length > LIMITS.depth + 4) fail("DEPTH_LIMIT", `YAML \u7ED3\u6784\u6DF1\u5EA6\u8D85\u8FC7 ${LIMITS.depth} \u5C42\u3002`);
      }
      yield* parser.end();
    }
    function parseYaml(source) {
      const composer = new YAML.Composer({
        version: "1.2",
        schema: "core",
        strict: true,
        prettyErrors: false,
        // We never call toJS(). Detect duplicates using Map.has below, in O(n),
        // rather than yaml's O(n²) duplicate scan on large flat mappings.
        uniqueKeys: false,
        customTags: (tags) => tags.map((tag) => /:(int|float)$/.test(tag.tag) ? { ...tag, resolve: (text) => new ExactNumber(text) } : tag)
      });
      let document;
      for (const doc of composer.compose(safeYamlTokens(source), true, source.length)) {
        if (document) fail("YAML_DOCUMENTS", "\u6BCF\u4FA7\u53EA\u652F\u6301\u4E00\u4E2A YAML \u6587\u6863\u3002");
        document = doc;
        const error = doc.errors[0] || doc.warnings[0];
        if (error) fail("YAML_SYNTAX", `YAML \u89E3\u6790\u5931\u8D25\uFF08${error.code}\uFF0C\u4F4D\u7F6E ${error.pos?.[0] ?? 0}\uFF09\uFF1B\u4E0D\u4F1A\u5FFD\u7565\u89E3\u6790\u8B66\u544A\u3002`);
      }
      const anchors = /* @__PURE__ */ new Map(), targets = /* @__PURE__ */ new WeakMap(), scanTick = budget();
      const scan = (node, depth) => {
        scanTick(depth);
        if (!node) return;
        if (node.anchor) anchors.set(node.anchor, node);
        if (YAML.isAlias(node)) {
          if (!anchors.has(node.source)) fail("YAML_ALIAS", "YAML \u522B\u540D\u5F15\u7528\u4E86\u5C1A\u672A\u5B9A\u4E49\u7684\u951A\u70B9\u3002");
          targets.set(node, anchors.get(node.source));
        } else if (YAML.isMap(node)) {
          const keys = /* @__PURE__ */ new Set();
          for (const pair of node.items) {
            scan(pair.key, depth + 1);
            if (!YAML.isScalar(pair.key) || typeof pair.key.value !== "string") {
              fail("YAML_KEY", "YAML \u5BF9\u8C61\u952E\u5FC5\u987B\u662F\u5B57\u7B26\u4E32\uFF1B\u4E0D\u652F\u6301\u590D\u6742\u952E\u3001\u522B\u540D\u952E\u6216\u975E\u5B57\u7B26\u4E32\u952E\uFF0C\u8BF7\u663E\u5F0F\u52A0\u5F15\u53F7\u3002");
            }
            if (keys.has(pair.key.value)) fail("DUPLICATE_KEY", "YAML \u542B\u91CD\u590D\u952E\uFF0C\u4E0D\u4F1A\u8986\u76D6\u539F\u503C\u3002");
            keys.add(pair.key.value);
            scan(pair.value, depth + 1);
          }
        } else if (YAML.isSeq(node)) {
          for (const child of node.items) scan(child, depth + 1);
        } else if (!YAML.isScalar(node)) fail("YAML_TYPE", "\u4E0D\u652F\u6301\u6B64 YAML \u8282\u70B9\u7C7B\u578B\u3002");
      };
      scan(document.contents, 0);
      const tick = budget(), active = /* @__PURE__ */ new Set();
      let expansions = 0;
      const convert = (node, depth) => {
        tick(depth);
        if (!node) return null;
        if (active.has(node)) fail("YAML_CYCLE", "YAML \u542B\u5FAA\u73AF\u5F15\u7528\uFF0C\u65E0\u6CD5\u8FDB\u884C\u7ED3\u6784\u5316\u5BF9\u6BD4\u3002");
        if (YAML.isAlias(node)) {
          if (++expansions > LIMITS.aliases) fail("ALIAS_LIMIT", `YAML \u522B\u540D\u5C55\u5F00\u6B21\u6570\u8D85\u8FC7 ${LIMITS.aliases}\u3002`);
          active.add(node);
          const result2 = convert(targets.get(node), depth);
          active.delete(node);
          return result2;
        }
        if (YAML.isScalar(node)) {
          const value = node.value;
          if (value === null || typeof value === "string" || typeof value === "boolean" || value instanceof ExactNumber) return value;
          fail("YAML_TYPE", "\u4E0D\u652F\u6301\u6B64 YAML \u6807\u91CF\u7C7B\u578B\u3002");
        }
        active.add(node);
        let result;
        if (YAML.isMap(node)) {
          result = /* @__PURE__ */ new Map();
          for (const { key, value } of node.items) {
            tick(depth + 1);
            result.set(key.value, convert(value, depth + 1));
          }
        } else result = node.items.map((child) => convert(child, depth + 1));
        active.delete(node);
        return result;
      };
      return convert(document.contents, 0);
    }
    var propertySpace = (char) => char === " " || char === "	" || char === "\f";
    function decodeProperty(text) {
      const chunks = [];
      let start = 0;
      for (let i = 0; i < text.length; i++) {
        if (text[i] !== "\\") continue;
        chunks.push(text.slice(start, i));
        const escape2 = text[++i];
        if (escape2 === "u") {
          const digits = text.slice(i + 1, i + 5);
          if (!/^[a-fA-F0-9]{4}$/.test(digits)) fail("PROPERTIES_ESCAPE", "Properties \u7684 Unicode \u8F6C\u4E49\u5FC5\u987B\u4E3A \\u \u52A0\u56DB\u4F4D\u5341\u516D\u8FDB\u5236\u6570\u5B57\u3002");
          chunks.push(String.fromCharCode(parseInt(digits, 16)));
          i += 4;
        } else chunks.push({ t: "	", r: "\r", n: "\n", f: "\f" }[escape2] ?? escape2 ?? "");
        start = i + 1;
      }
      chunks.push(text.slice(start));
      return chunks.join("");
    }
    function parseProperties(source, warnings) {
      const result = /* @__PURE__ */ new Map(), tick = budget();
      let pieces = [], logicalLength = 0, continuing = false, offset = 0, duplicates = 0;
      tick(0);
      const consume = (line, allowEmpty = false) => {
        if (!line.length && !allowEmpty) return;
        let keyEnd = 0, escaped = false;
        while (keyEnd < line.length) {
          const char = line[keyEnd];
          if (!escaped && (propertySpace(char) || char === "=" || char === ":")) break;
          escaped = char === "\\" && !escaped;
          keyEnd++;
        }
        let valueStart = keyEnd;
        while (propertySpace(line[valueStart])) valueStart++;
        if (line[valueStart] === "=" || line[valueStart] === ":") valueStart++;
        while (propertySpace(line[valueStart])) valueStart++;
        tick(1);
        tick(1);
        const key = decodeProperty(line.slice(0, keyEnd));
        if (result.has(key)) duplicates++;
        result.set(key, decodeProperty(line.slice(valueStart)));
      };
      while (offset < source.length) {
        let end = offset;
        while (end < source.length && source[end] !== "\r" && source[end] !== "\n") end++;
        let line = source.slice(offset, end);
        offset = end + (source[end] === "\r" && source[end + 1] === "\n" ? 2 : 1);
        let start = 0;
        while (propertySpace(line[start])) start++;
        line = line.slice(start);
        if ((!continuing || logicalLength === 0) && (!line || line[0] === "#" || line[0] === "!")) {
          pieces = [];
          logicalLength = 0;
          continuing = false;
          continue;
        }
        let slashes = 0;
        for (let i = line.length - 1; i >= 0 && line[i] === "\\"; i--) slashes++;
        continuing = slashes % 2 === 1;
        const piece = continuing ? line.slice(0, -1) : line;
        pieces.push(piece);
        logicalLength += piece.length;
        if (!continuing) {
          consume(pieces.join(""));
          pieces = [];
          logicalLength = 0;
        }
      }
      if (pieces.length) consume(pieces.join(""), !/[\r\n]$/.test(source));
      if (duplicates) warnings.push(`Properties \u6309 Java \u89C4\u8303\u4F7F\u7528\u6700\u540E\u4E00\u4E2A\u91CD\u590D\u952E\u7684\u503C\uFF0C\u5171\u8986\u76D6 ${duplicates} \u6B21\u3002`);
      return result;
    }
    function writer(limit) {
      const parts = [];
      let bytes = 0, truncated = false;
      return {
        append(text) {
          if (truncated) return;
          const size = Buffer.byteLength(text);
          if (size <= limit - bytes) {
            parts.push(text);
            bytes += size;
            return;
          }
          let prefix = Buffer.from(text).subarray(0, limit - bytes).toString("utf8");
          if (Buffer.byteLength(prefix) > limit - bytes || prefix.endsWith("\uFFFD")) prefix = prefix.slice(0, -1);
          parts.push(prefix);
          bytes += Buffer.byteLength(prefix);
          truncated = true;
        },
        get truncated() {
          return truncated;
        },
        text: () => parts.join("")
      };
    }
    function quoteInto(out, text) {
      out.append('"');
      for (let i = 0; i < text.length && !out.truncated; i += 256) out.append(JSON.stringify(text.slice(i, i + 256)).slice(1, -1));
      out.append('"');
    }
    function serializeInto(out, value) {
      if (out.truncated) return;
      if (value instanceof ExactNumber) out.append(value.text);
      else if (typeof value === "string") quoteInto(out, value);
      else if (value instanceof Map) {
        out.append("{");
        let index = 0;
        for (const [key, child] of value) {
          if (out.truncated) break;
          if (index++) out.append(",");
          quoteInto(out, key);
          out.append(":");
          serializeInto(out, child);
        }
        out.append("}");
      } else if (Array.isArray(value)) {
        out.append("[");
        for (let i = 0; i < value.length && !out.truncated; i++) {
          if (i) out.append(",");
          serializeInto(out, value[i]);
        }
        out.append("]");
      } else out.append(String(value));
    }
    var descriptor = (value) => {
      const out = writer(LIMITS.previewBytes - 32);
      serializeInto(out, value);
      return { type: typeOf(value), text: out.text() + (out.truncated ? "\u2026[\u9884\u89C8\u622A\u65AD]" : ""), truncated: out.truncated };
    };
    function pointer(parent, key) {
      const result = `${parent}/${String(key).replace(/~/g, "~0").replace(/\//g, "~1")}`;
      if (Buffer.byteLength(result) > LIMITS.pathBytes) fail("PATH_LIMIT", `JSON Pointer \u8DEF\u5F84\u8D85\u8FC7 ${LIMITS.pathBytes} \u5B57\u8282\u3002`);
      return result;
    }
    function structuralDiff(p) {
      if (!p || typeof p !== "object") fail("INPUT", "\u8BF7\u8F93\u5165\u5DE6\u53F3\u6587\u672C\u53CA\u683C\u5F0F\u3002");
      const warnings = [];
      for (const side of ["left", "right"]) {
        if (typeof p[side] !== "string") fail("INPUT", `${side} \u5FC5\u987B\u662F\u6587\u672C\u3002`);
        if (p[side].length > LIMITS.inputBytes || Buffer.byteLength(p[side]) > LIMITS.inputBytes) fail("INPUT_LIMIT", `${side} \u8F93\u5165\u4E0D\u80FD\u8D85\u8FC7 5 MiB\uFF08UTF-8\uFF09\u3002`);
        if (!["json", "yaml", "properties"].includes(p[`${side}Format`])) fail("FORMAT", `${side} \u683C\u5F0F\u5FC5\u987B\u4E3A json\u3001yaml \u6216 properties\u3002`);
      }
      if (p.leftFormat === "properties" || p.rightFormat === "properties") warnings.push('Properties \u6309 Java Reader \u6587\u672C\u89C4\u5219\u89E3\u6790\uFF1B\u6240\u6709\u503C\u5747\u4E3A\u5B57\u7B26\u4E32\uFF0C\u952E\u4E2D\u7684\u70B9\u4E0D\u5206\u5C42\u3002\u5B57\u7B26\u4E32 "1" \u4E0E\u6570\u5B57 1 \u4E0D\u76F8\u7B49\u3002');
      if (p.leftFormat === "yaml" || p.rightFormat === "yaml") warnings.push("YAML \u4F7F\u7528 1.2 Core\uFF1A\u53EA\u63A5\u53D7\u5B57\u7B26\u4E32\u5BF9\u8C61\u952E\u53CA JSON \u6570\u636E\u7C7B\u578B\uFF1B\u6CE8\u91CA\u3001\u951A\u70B9\u540D\u79F0\u548C\u6392\u7248\u4E0D\u53C2\u4E0E\u6BD4\u8F83\uFF0C<< \u662F\u666E\u901A\u952E\uFF08\u4E0D\u6267\u884C\u5408\u5E76\uFF09\u3002");
      const parse = (text, format) => format === "json" ? parseJson(text) : format === "yaml" ? parseYaml(text) : parseProperties(text, warnings);
      const left = parse(p.left, p.leftFormat), right = parse(p.right, p.rightFormat);
      const changes = [], counts = { added: 0, removed: 0, changed: 0, total: 0, complete: true };
      const report = writer(LIMITS.outputBytes - 8192);
      let previewTruncated = false;
      const stop = {};
      const add = (path, kind, before, after) => {
        if (changes.length >= LIMITS.changes) {
          counts.complete = false;
          throw stop;
        }
        const change = { path, kind };
        report.append(`
${kind} `);
        quoteInto(report, path);
        report.append(path === "" ? "\uFF08\u6839\uFF09\n" : "\n");
        if (kind !== "added") {
          change.before = descriptor(before);
          report.append(`  before (${typeOf(before)}): `);
          serializeInto(report, before);
          report.append("\n");
        }
        if (kind !== "removed") {
          change.after = descriptor(after);
          report.append(`  after (${typeOf(after)}): `);
          serializeInto(report, after);
          report.append("\n");
        }
        previewTruncated ||= !!(change.before?.truncated || change.after?.truncated);
        changes.push(change);
        counts[kind]++;
        counts.total++;
      };
      const compare = (before, after, path) => {
        const type = typeOf(before);
        if (type !== typeOf(after)) return add(path, "changed", before, after);
        if (type === "object") {
          for (const [key, value] of before) {
            const childPath = pointer(path, key);
            if (!after.has(key)) add(childPath, "removed", value);
            else compare(value, after.get(key), childPath);
          }
          for (const [key, value] of after) if (!before.has(key)) add(pointer(path, key), "added", void 0, value);
        } else if (type === "array") {
          for (let i = 0; i < Math.max(before.length, after.length); i++) {
            const childPath = pointer(path, i);
            if (i >= before.length) add(childPath, "added", void 0, after[i]);
            else if (i >= after.length) add(childPath, "removed", before[i]);
            else compare(before[i], after[i], childPath);
          }
        } else if (type === "number" ? before.key !== after.key : before !== after) add(path, "changed", before, after);
      };
      try {
        compare(left, right, "");
      } catch (error) {
        if (error !== stop) throw error;
      }
      if (!counts.complete) warnings.push(`\u53D8\u5316\u5DF2\u622A\u65AD\uFF1A\u4EC5\u4FDD\u7559\u524D ${LIMITS.changes} \u6761\uFF0C\u7EDF\u8BA1\u4E3A\u5DF2\u4FDD\u7559\u6570\u91CF\uFF0C\u5E76\u975E\u5168\u90E8\u5DEE\u5F02\uFF1B\u5BFC\u51FA\u540C\u6837\u4E0D\u5305\u542B\u4F59\u4E0B\u53D8\u5316\u3002`);
      if (report.truncated) warnings.push("\u5BFC\u51FA output \u5DF2\u622A\u65AD\u81F3 4 MiB \u5B89\u5168\u4E0A\u9650\uFF1B\u53EF\u80FD\u5728\u503C\u4E2D\u95F4\u7ED3\u675F\uFF0C\u4E0D\u662F\u5B8C\u6574\u62A5\u544A\u3002");
      if (previewTruncated) warnings.push("\u5217\u8868\u5355\u503C\u9884\u89C8\u5DF2\u622A\u65AD\uFF1B\u5BFC\u51FA\u4F7F\u7528\u5B8C\u6574\u503C\uFF0C\u9664\u975E\u53E6\u6709 output \u6216\u53D8\u5316\u622A\u65AD\u8B66\u544A\u3002");
      const summary = counts.total ? `${counts.complete ? "" : "\u81F3\u5C11 "}\u53D1\u73B0 ${counts.total} \u5904\u5DEE\u5F02\uFF1A\u65B0\u589E ${counts.added}\uFF0C\u5220\u9664 ${counts.removed}\uFF0C\u4FEE\u6539 ${counts.changed}\u3002` : "\u65E0\u5DEE\u5F02\uFF1A\u4E24\u4FA7\u7ED3\u6784\u548C\u503C\u4E00\u81F4\u3002";
      const output = [summary, "\u5BF9\u8C61\u5FFD\u7565\u952E\u5E8F\uFF1B\u6570\u7EC4\u6309\u7D22\u5F15\u6BD4\u8F83\uFF08\u4E0D\u662F\u79FB\u52A8\u68C0\u6D4B\uFF09\uFF1B\u6570\u5B57\u6309\u7CBE\u786E\u6570\u503C\u6BD4\u8F83\uFF0C\u5FFD\u7565\u6570\u5B57\u5199\u6CD5\uFF1B\u8DEF\u5F84\u4F7F\u7528 JSON Pointer\uFF0C\u7A7A\u8DEF\u5F84\u8868\u793A\u6839\u3002", ...warnings.map((w) => `\u8B66\u544A\uFF1A${w}`), report.text(), report.truncated ? "\n[output \u5DF2\u622A\u65AD]" : ""].join("\n");
      return {
        changes,
        counts,
        output,
        warnings,
        truncated: !counts.complete || report.truncated,
        changesTruncated: !counts.complete,
        outputTruncated: report.truncated,
        previewTruncated,
        arrayMode: "index",
        pathFormat: "json-pointer"
      };
    }
    module2.exports = { structuralDiff, LIMITS };
  }
});

// src/devdesk/core.cjs
var require_core = __commonJS({
  "src/devdesk/core.cjs"(exports2, module2) {
    "use strict";
    var crypto = require("node:crypto");
    var { promisify, TextDecoder } = require("node:util");
    var YAML = require_dist();
    var { diffLines } = require_libcjs();
    var { sm4Cbc } = require_sm42();
    var { parseRequest } = require_request_import();
    var { cron } = require_cron();
    var { sql } = require_sql_tools();
    var { textBatch } = require_text_tools();
    var { structuralDiff } = require_structural_diff();
    var generateKeyPair = promisify(crypto.generateKeyPair);
    function fail(message) {
      throw new Error(message);
    }
    function check(condition, message) {
      if (!condition) fail(message);
    }
    function text(value, name = "\u6587\u672C", fallback) {
      if (value === void 0 && fallback !== void 0) return fallback;
      check(typeof value === "string", `${name}\u5FC5\u987B\u662F\u5B57\u7B26\u4E32`);
      check(value.length <= 1e7, `${name}\u8FC7\u957F\uFF08\u6700\u591A 1000 \u4E07\u5B57\u7B26\uFF09`);
      return value;
    }
    function choice(value, choices, name, fallback) {
      const selected = value === void 0 ? fallback : value;
      check(choices.includes(selected), `${name}\u4EC5\u652F\u6301\uFF1A${choices.join("\u3001")}`);
      return selected;
    }
    function integer(value, min, max, name, fallback) {
      const n = value === void 0 ? fallback : Number(value);
      check(
        value !== "" && value !== null && typeof value !== "boolean" && Number.isInteger(n) && n >= min && n <= max,
        `${name}\u5FC5\u987B\u662F ${min}\uFF5E${max} \u7684\u6574\u6570`
      );
      return n;
    }
    function boolean(value, fallback, name) {
      check(value === void 0 || typeof value === "boolean", `${name}\u5FC5\u987B\u662F\u5E03\u5C14\u503C`);
      return value === void 0 ? fallback : value;
    }
    function bytes(value, encoding, name) {
      const input = text(value, name);
      if (encoding === "utf8") return Buffer.from(input, "utf8");
      if (encoding === "hex") {
        check(/^(?:[0-9a-fA-F]{2})*$/.test(input), `${name}\u4E0D\u662F\u6709\u6548\u7684\u5341\u516D\u8FDB\u5236\uFF08\u5FC5\u987B\u4E3A\u5076\u6570\u4F4D\uFF09`);
        return Buffer.from(input, "hex");
      }
      if (encoding === "base64") {
        const compact = input.replace(/[\t\r\n ]/g, "");
        check(
          /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}(?:==)?|[A-Za-z0-9+/]{3}=?)?$/.test(compact),
          `${name}\u4E0D\u662F\u6709\u6548\u7684 Base64`
        );
        const result = Buffer.from(compact, "base64");
        check(result.toString("base64").replace(/=+$/, "") === compact.replace(/=+$/, ""), `${name}\u4E0D\u662F\u89C4\u8303\u7684 Base64`);
        return result;
      }
      fail(`${name}\u7F16\u7801\u4E0D\u53D7\u652F\u6301`);
    }
    function utf8(buffer, name = "\u7ED3\u679C") {
      try {
        return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer);
      } catch {
        fail(`${name}\u4E0D\u662F\u6709\u6548\u7684 UTF-8 \u6587\u672C`);
      }
    }
    function hash(p) {
      const algorithm = choice(p.algorithm, ["md5", "sha1", "sha256", "sha512"], "\u6458\u8981\u7B97\u6CD5", "sha256");
      const encoding = choice(p.encoding, ["hex", "base64"], "\u8F93\u51FA\u7F16\u7801", "hex");
      return { output: crypto.createHash(algorithm).update(text(p.text)).digest(encoding) };
    }
    function cipher(p) {
      const mode = choice(p.mode, ["encrypt", "decrypt"], "\u52A0\u5BC6\u6A21\u5F0F");
      const algorithm = choice(p.algorithm, ["aes-256-cbc", "aes-128-cbc", "aes-256-gcm", "sm4-cbc"], "\u52A0\u5BC6\u7B97\u6CD5");
      const keyEncoding = choice(p.keyEncoding, ["utf8", "hex", "base64"], "\u5BC6\u94A5\u7F16\u7801", "utf8");
      const inputEncoding = choice(p.inputEncoding, ["base64", "hex"], "\u5BC6\u6587\u8F93\u5165\u7F16\u7801", "base64");
      const outputEncoding = choice(p.outputEncoding, ["base64", "hex"], "\u5BC6\u6587\u8F93\u51FA\u7F16\u7801", "base64");
      check(algorithm === "sm4-cbc" || crypto.getCiphers().includes(algorithm), `\u5F53\u524D\u8FD0\u884C\u73AF\u5883\u4E0D\u652F\u6301 ${algorithm}`);
      const key = bytes(p.key, keyEncoding, "\u5BC6\u94A5");
      const iv = bytes(p.iv, keyEncoding, "IV");
      const gcm = algorithm === "aes-256-gcm";
      const keyLength = algorithm.startsWith("aes-256") ? 32 : 16;
      check(key.length === keyLength, `\u5BC6\u94A5\u5FC5\u987B\u4E3A ${keyLength} \u5B57\u8282\uFF0C\u5F53\u524D\u4E3A ${key.length} \u5B57\u8282`);
      check(iv.length === (gcm ? 12 : 16), `IV \u5FC5\u987B\u4E3A ${gcm ? 12 : 16} \u5B57\u8282\uFF0C\u5F53\u524D\u4E3A ${iv.length} \u5B57\u8282`);
      const input = mode === "encrypt" ? Buffer.from(text(p.text), "utf8") : bytes(p.text, inputEncoding, "\u5BC6\u6587");
      if (algorithm === "sm4-cbc") {
        const result = sm4Cbc(mode, input, key, iv);
        return { output: mode === "encrypt" ? result.toString(outputEncoding) : utf8(result, "\u89E3\u5BC6\u7ED3\u679C") };
      }
      let tag;
      if (gcm && mode === "decrypt") {
        check(typeof p.tag === "string" && p.tag.length > 0, "GCM \u89E3\u5BC6\u5FC5\u987B\u63D0\u4F9B Base64 \u8BA4\u8BC1\u6807\u7B7E tag");
        tag = bytes(p.tag, "base64", "GCM \u8BA4\u8BC1\u6807\u7B7E");
        check(tag.length === 16, "GCM \u8BA4\u8BC1\u6807\u7B7E\u5FC5\u987B\u4E3A 16 \u5B57\u8282");
      }
      let output;
      let engine;
      try {
        const options = gcm ? { authTagLength: 16 } : void 0;
        engine = mode === "encrypt" ? crypto.createCipheriv(algorithm, key, iv, options) : crypto.createDecipheriv(algorithm, key, iv, options);
        if (tag) engine.setAuthTag(tag);
        output = Buffer.concat([engine.update(input), engine.final()]);
      } catch {
        fail(mode === "decrypt" ? "\u89E3\u5BC6\u5931\u8D25\uFF1A\u8BF7\u68C0\u67E5\u5BC6\u94A5\u3001IV\u3001\u5BC6\u6587\u548C\u8BA4\u8BC1\u6807\u7B7E\uFF0C\u6570\u636E\u4E5F\u53EF\u80FD\u5DF2\u88AB\u7BE1\u6539" : "\u52A0\u5BC6\u5931\u8D25\uFF1A\u8BF7\u68C0\u67E5\u7B97\u6CD5\u3001\u5BC6\u94A5\u548C IV");
      }
      if (mode === "decrypt") return { output: utf8(output, "\u89E3\u5BC6\u7ED3\u679C") };
      return { output: output.toString(outputEncoding), ...gcm ? { tag: engine.getAuthTag().toString("base64") } : {} };
    }
    async function rsaGenerate(p) {
      const bits = integer(p.bits, 2048, 4096, "RSA \u4F4D\u6570", 2048);
      check([2048, 3072, 4096].includes(bits), "RSA \u4F4D\u6570\u4EC5\u652F\u6301 2048\u30013072\u30014096");
      return generateKeyPair("rsa", {
        modulusLength: bits,
        publicKeyEncoding: { type: "spki", format: "pem" },
        privateKeyEncoding: { type: "pkcs8", format: "pem" }
      });
    }
    function asymmetricKey(value, privateKey, algorithm) {
      let key;
      try {
        key = privateKey ? crypto.createPrivateKey(text(value, "\u79C1\u94A5")) : crypto.createPublicKey(text(value, "\u516C\u94A5"));
      } catch {
        fail(`\u65E0\u6CD5\u8BFB\u53D6 ${privateKey ? "PEM \u79C1\u94A5\uFF08\u4E0D\u652F\u6301\u52A0\u5BC6\u79C1\u94A5\uFF09" : "PEM \u516C\u94A5"}`);
      }
      if (algorithm === "ES256") {
        check(key.asymmetricKeyType === "ec" && key.asymmetricKeyDetails?.namedCurve === "prime256v1", "ES256 \u5FC5\u987B\u4F7F\u7528 P-256\uFF08prime256v1\uFF09\u692D\u5706\u66F2\u7EBF\u5BC6\u94A5");
      } else {
        check(key.asymmetricKeyType === "rsa", "\u5FC5\u987B\u4F7F\u7528 RSA \u5BC6\u94A5\uFF08\u4E0D\u652F\u6301 RSA-PSS \u4E13\u7528\u5BC6\u94A5\uFF09");
        check(key.asymmetricKeyDetails?.modulusLength >= 2048, "RSA \u5BC6\u94A5\u957F\u5EA6\u81F3\u5C11\u4E3A 2048 \u4F4D");
      }
      return key;
    }
    function rsa(p) {
      const mode = choice(p.mode, ["encrypt", "decrypt"], "RSA \u6A21\u5F0F");
      const key = asymmetricKey(p.key, mode === "decrypt", "RS256");
      const options = { key, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" };
      const input = mode === "encrypt" ? Buffer.from(text(p.text), "utf8") : bytes(p.text, "base64", "RSA \u5BC6\u6587");
      if (mode === "encrypt") {
        const maximum = Math.ceil(key.asymmetricKeyDetails.modulusLength / 8) - 66;
        check(input.length <= maximum, `RSA OAEP-SHA256 \u660E\u6587\u6700\u591A ${maximum} \u5B57\u8282\uFF0C\u5F53\u524D\u4E3A ${input.length} \u5B57\u8282`);
      }
      let output;
      try {
        output = mode === "encrypt" ? crypto.publicEncrypt(options, input) : crypto.privateDecrypt(options, input);
      } catch {
        fail("RSA \u5904\u7406\u5931\u8D25\uFF1A\u8BF7\u68C0\u67E5\u5BC6\u94A5\u548C\u5BC6\u6587\uFF08\u4F7F\u7528 OAEP-SHA256\uFF09");
      }
      return { output: mode === "encrypt" ? output.toString("base64") : utf8(output, "RSA \u89E3\u5BC6\u7ED3\u679C") };
    }
    var JWT_ALGORITHMS = { HS256: "sha256", HS384: "sha384", HS512: "sha512", RS256: "sha256", ES256: "sha256" };
    function jsonObject(value, name) {
      let parsed = value;
      if (typeof parsed === "string") {
        try {
          parsed = JSON.parse(parsed);
        } catch {
          fail(`${name}\u4E0D\u662F\u6709\u6548\u7684 JSON`);
        }
      }
      check(parsed !== null && typeof parsed === "object" && !Array.isArray(parsed), `${name}\u5FC5\u987B\u662F JSON \u5BF9\u8C61`);
      try {
        const serialized = JSON.stringify(parsed);
        check(serialized !== void 0, `${name}\u65E0\u6CD5\u5E8F\u5217\u5316`);
        return JSON.parse(serialized);
      } catch {
        fail(`${name}\u5FC5\u987B\u662F\u53EF\u5E8F\u5217\u5316\u7684 JSON \u5BF9\u8C61`);
      }
    }
    function base64url(value, name) {
      check(typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value), `${name}\u4E0D\u662F\u6709\u6548\u7684 Base64URL`);
      const decoded = Buffer.from(value, "base64url");
      check(decoded.toString("base64url") === value, `${name}\u4E0D\u662F\u89C4\u8303\u7684 Base64URL`);
      return decoded;
    }
    function jwtKey(value, algorithm, signing) {
      if (!algorithm.startsWith("HS")) return asymmetricKey(value, signing, algorithm);
      const key = text(value, "HMAC \u5BC6\u94A5");
      check(key.length > 0, "HMAC \u5BC6\u94A5\u4E0D\u80FD\u4E3A\u7A7A");
      check(!/-----BEGIN [^-]*KEY-----/.test(key), "HMAC \u4E0D\u5141\u8BB8\u4F7F\u7528 PEM \u516C\u79C1\u94A5\uFF0C\u4EE5\u9632\u6B62 JWT \u7B97\u6CD5\u6DF7\u6DC6");
      return Buffer.from(key, "utf8");
    }
    function jwt(p) {
      const mode = choice(p.mode, ["decode", "sign", "verify"], "JWT \u6A21\u5F0F");
      if (mode === "sign") {
        const algorithm2 = choice(p.algorithm, Object.keys(JWT_ALGORITHMS), "JWT \u7B97\u6CD5", "HS256");
        const payload2 = jsonObject(p.payload, "JWT \u8F7D\u8377");
        const inputHeader = jsonObject(p.header === void 0 || p.header === "" ? {} : p.header, "JWT \u5934\u90E8");
        check(inputHeader.alg === void 0 || inputHeader.alg === algorithm2, "JWT \u5934\u90E8 alg \u5FC5\u987B\u4E0E\u6240\u9009\u7B97\u6CD5\u4E00\u81F4\uFF0C\u7981\u6B62 none");
        check(inputHeader.crit === void 0 && inputHeader.b64 === void 0, "\u4E0D\u652F\u6301 JWT crit \u6216 b64 \u6269\u5C55\u5934\u90E8");
        const header2 = { typ: "JWT", ...inputHeader, alg: algorithm2 };
        const data2 = Buffer.from(`${Buffer.from(JSON.stringify(header2)).toString("base64url")}.${Buffer.from(JSON.stringify(payload2)).toString("base64url")}`);
        const key2 = jwtKey(p.key, algorithm2, true);
        const signature2 = algorithm2.startsWith("HS") ? crypto.createHmac(JWT_ALGORITHMS[algorithm2], key2).update(data2).digest() : crypto.sign(JWT_ALGORITHMS[algorithm2], data2, { key: key2, dsaEncoding: "ieee-p1363" });
        return { output: `${data2.toString()}.${signature2.toString("base64url")}` };
      }
      const parts = text(p.token, "JWT").trim().split(".");
      check(parts.length === 3, "JWT \u5FC5\u987B\u5305\u542B\u4EE5\u70B9\u5206\u9694\u7684\u5934\u90E8\u3001\u8F7D\u8377\u548C\u7B7E\u540D\u4E09\u90E8\u5206");
      const header = jsonObject(utf8(base64url(parts[0], "JWT \u5934\u90E8")), "JWT \u5934\u90E8");
      const payload = jsonObject(utf8(base64url(parts[1], "JWT \u8F7D\u8377")), "JWT \u8F7D\u8377");
      check(typeof header.alg === "string" && header.alg.toLowerCase() !== "none", "JWT \u7981\u6B62 none \u6216\u7F3A\u5931\u7684\u7B7E\u540D\u7B97\u6CD5");
      const signature = base64url(parts[2], "JWT \u7B7E\u540D");
      const parsed = { header, payload, signature: parts[2] };
      if (mode === "decode") return { ...parsed, output: JSON.stringify(parsed, null, 2), message: "\u4EC5\u89E3\u6790 JWT \u5185\u5BB9\uFF0C\u672A\u9A8C\u8BC1\u7B7E\u540D\u6216\u6709\u6548\u671F\uFF1B\u8BF7\u52FF\u636E\u6B64\u4FE1\u4EFB\u8F7D\u8377" };
      const algorithm = choice(p.algorithm, Object.keys(JWT_ALGORITHMS), "JWT \u7B97\u6CD5", "HS256");
      const invalid = (message) => ({ ...parsed, valid: false, message });
      if (header.alg !== algorithm) return invalid("\u7B7E\u540D\u672A\u9A8C\u8BC1\uFF1A\u4EE4\u724C alg \u4E0E\u6240\u9009\u7B97\u6CD5\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u62D2\u7EDD\u4EE5\u9632\u6B62\u7B97\u6CD5\u6DF7\u6DC6");
      if (header.crit !== void 0 || header.b64 !== void 0) return invalid("\u7B7E\u540D\u672A\u9A8C\u8BC1\uFF1A\u4E0D\u652F\u6301 crit \u6216 b64 \u6269\u5C55\u5934\u90E8");
      const key = jwtKey(p.key, algorithm, false);
      const data = Buffer.from(`${parts[0]}.${parts[1]}`);
      let valid;
      try {
        if (algorithm.startsWith("HS")) {
          const expected = crypto.createHmac(JWT_ALGORITHMS[algorithm], key).update(data).digest();
          valid = expected.length === signature.length && crypto.timingSafeEqual(expected, signature);
        } else {
          valid = (algorithm !== "ES256" || signature.length === 64) && crypto.verify(JWT_ALGORITHMS[algorithm], data, { key, dsaEncoding: "ieee-p1363" }, signature);
        }
      } catch {
        valid = false;
      }
      if (!valid) return invalid("\u7B7E\u540D\u9A8C\u8BC1\u5931\u8D25\uFF1A\u5BC6\u94A5\u4E0D\u5339\u914D\u6216\u4EE4\u724C\u5DF2\u88AB\u7BE1\u6539");
      for (const claim of ["exp", "nbf"]) {
        if (payload[claim] !== void 0 && (typeof payload[claim] !== "number" || !Number.isFinite(payload[claim]))) {
          return invalid(`\u7B7E\u540D\u6709\u6548\uFF0C\u4F46 ${claim} \u5FC5\u987B\u662F\u4EE5\u79D2\u4E3A\u5355\u4F4D\u7684\u6570\u503C\u65F6\u95F4\u6233`);
        }
      }
      const now = Date.now() / 1e3;
      if (payload.exp !== void 0 && now >= payload.exp) return invalid("\u7B7E\u540D\u6709\u6548\uFF0C\u4F46\u4EE4\u724C\u5DF2\u8FC7\u671F\uFF08exp\uFF09");
      if (payload.nbf !== void 0 && now < payload.nbf) return invalid("\u7B7E\u540D\u6709\u6548\uFF0C\u4F46\u4EE4\u724C\u5C1A\u672A\u751F\u6548\uFF08nbf\uFF09");
      return { ...parsed, valid: true, message: "\u7B7E\u540D\u6709\u6548\uFF0Cexp / nbf \u65F6\u95F4\u58F0\u660E\u6821\u9A8C\u901A\u8FC7\uFF08\u5982\u6709\uFF09\uFF1B\u672A\u6821\u9A8C\u7B7E\u53D1\u8005\u6216\u53D7\u4F17" };
    }
    function password(p) {
      const length = integer(p.length, 4, 256, "\u5BC6\u7801\u957F\u5EA6", 16);
      const count = integer(p.count, 1, 100, "\u5BC6\u7801\u6570\u91CF", 5);
      const exclude = boolean(p.excludeSimilar, true, "\u6392\u9664\u76F8\u4F3C\u5B57\u7B26");
      const options = { upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", lower: "abcdefghijklmnopqrstuvwxyz", digits: "0123456789", symbols: "!@#$%^&*()-_=+[]{};:,.?/~" };
      const groups = Object.entries(options).filter(([name]) => boolean(p[name], true, name)).map(([, chars]) => exclude ? chars.replace(/[Il1O0o]/g, "") : chars);
      check(groups.length > 0, "\u81F3\u5C11\u542F\u7528\u4E00\u79CD\u5B57\u7B26\u7C7B\u578B");
      check(length >= groups.length, "\u5BC6\u7801\u957F\u5EA6\u4E0D\u8DB3\u4EE5\u5305\u542B\u6BCF\u79CD\u5DF2\u542F\u7528\u5B57\u7B26\u7C7B\u578B");
      const alphabet = groups.join("");
      const passwords = Array.from({ length: count }, () => {
        const chars = groups.map((group) => group[crypto.randomInt(group.length)]);
        while (chars.length < length) chars.push(alphabet[crypto.randomInt(alphabet.length)]);
        for (let i = chars.length - 1; i > 0; i--) {
          const j = crypto.randomInt(i + 1);
          [chars[i], chars[j]] = [chars[j], chars[i]];
        }
        return chars.join("");
      });
      const entropy = Math.floor(((length - groups.length) * Math.log2(alphabet.length) + groups.reduce((sum, group) => sum + Math.log2(group.length), 0)) * 100) / 100;
      return { output: passwords.join("\n"), passwords, entropy };
    }
    var META_HEADER = "# @devdesk-properties v1";
    var META_PREFIX = "# @devdesk ";
    var COMMENT_FIELDS = ["commentBefore", "comment", "keyCommentBefore", "keyComment"];
    var FORMAT_WARNING = "\u7C7B\u578B\u3001\u6570\u7EC4\u548C\u6CE8\u91CA\u4F4D\u7F6E\u901A\u8FC7 @devdesk \u5143\u6570\u636E\u5C3D\u529B\u4FDD\u7559\uFF1B\u7F29\u8FDB\u3001\u5F15\u53F7\u3001\u7A7A\u884C\u6570\u91CF\u7B49\u539F\u59CB\u683C\u5F0F\u4E0D\u4FDD\u8BC1\u5B8C\u5168\u4E00\u81F4";
    function escapeProperty(value, key = false) {
      return String(value).replace(/[\\\n\r\t\f:=#! .\[\]]/g, (char, offset) => {
        const controls = { "\\": "\\\\", "\n": "\\n", "\r": "\\r", "	": "\\t", "\f": "\\f" };
        if (controls[char]) return controls[char];
        if (key || char === " " && offset === 0) return `\\${char}`;
        return char;
      });
    }
    function propertyPath(path) {
      return path.map((part, index) => typeof part === "number" ? `[${part}]` : `${index ? "." : ""}${part === "" ? "\\e" : escapeProperty(part, true)}`).join("");
    }
    function scalarType(value) {
      if (value === null) return "null";
      if (typeof value === "bigint") return "integer";
      return typeof value;
    }
    function scalarText(value) {
      if (value === null) return "null";
      if (Number.isNaN(value)) return ".nan";
      if (value === Infinity) return ".inf";
      if (value === -Infinity) return "-.inf";
      if (Object.is(value, -0)) return "-0";
      return String(value);
    }
    function yamlToProperties(source, preserveMetadata = false) {
      const doc = YAML.parseDocument(source, { uniqueKeys: false, intAsBigInt: true, keepSourceTokens: true });
      check(doc.errors.length === 0, `YAML \u89E3\u6790\u5931\u8D25\uFF1A${doc.errors.map((error) => error.message).join("\uFF1B")}`);
      check(YAML.isMap(doc.contents) || YAML.isSeq(doc.contents), "YAML \u6839\u8282\u70B9\u5FC5\u987B\u662F\u5BF9\u8C61\u6216\u6570\u7EC4\uFF0C\u4E0D\u80FD\u662F\u6807\u91CF\u6216\u7A7A\u6587\u6863");
      const warnings = [preserveMetadata ? FORMAT_WARNING : "\u672A\u6DFB\u52A0\u8F85\u52A9\u6807\u8BB0\uFF1B\u666E\u901A Properties \u7684\u503C\u5728\u8F6C\u56DE YAML \u65F6\u6309\u5B57\u7B26\u4E32\u5904\u7406\uFF0C\u7A7A\u5BF9\u8C61\u3001\u7A7A\u6570\u7EC4\u548C\u539F\u59CB\u6CE8\u91CA\u4F4D\u7F6E\u65E0\u6CD5\u7CBE\u786E\u8FD8\u539F", ...doc.warnings.map((w) => `YAML \u63D0\u793A\uFF1A${w.message}`)];
      const lines = preserveMetadata ? [META_HEADER] : [];
      const commentLine = (line) => preserveMetadata && line.startsWith(" @devdesk") ? `# @devdesk-comment ${JSON.stringify(line)}` : !preserveMetadata && `#${line}` === META_HEADER ? `# ${line}` : `#${line}`;
      function emit(meta, node, key) {
        const comments = { commentBefore: node?.commentBefore, comment: node?.comment, keyCommentBefore: key?.commentBefore, keyComment: key?.comment };
        if (node?.spaceBefore) {
          lines.push("");
          meta.spaceBefore = true;
        }
        if (key?.spaceBefore) {
          lines.push("");
          meta.keySpaceBefore = true;
        }
        for (const field of preserveMetadata ? COMMENT_FIELDS : ["keyCommentBefore", "keyComment", "commentBefore", "comment"]) {
          if (!preserveMetadata && meta.type === "document" && field === "comment") continue;
          if (comments[field] != null) {
            const values = comments[field].split("\n");
            lines.push(...values.map(commentLine));
            if (!preserveMetadata && (meta.type === "document" || ["map", "sequence"].includes(meta.type) && field.startsWith("key"))) lines.push("");
            (meta.comments ||= []).push([field, values.length]);
          }
        }
        if (preserveMetadata) lines.push(`${META_PREFIX}${JSON.stringify(meta)}`);
      }
      emit({ type: "document" }, doc);
      let visited = 0;
      let structureBudget = 0;
      const ancestors = /* @__PURE__ */ new Set();
      function visit(original, path, key) {
        check(path.length <= 64 && ++visited <= 5e4, "YAML \u7ED3\u6784\u8FC7\u6DF1\u6216\u8282\u70B9\u8FC7\u591A\uFF08\u6700\u591A 64 \u5C42\u300150000 \u8282\u70B9\uFF09");
        structureBudget += path.length + 1;
        check(structureBudget <= 2e5, "YAML \u7ED3\u6784\u8FC7\u5927\uFF0C\u8BF7\u51CF\u5C11\u8282\u70B9\u6216\u5D4C\u5957\u5C42\u6570");
        let node = original;
        if (YAML.isAlias(node)) {
          warnings.push("YAML \u522B\u540D\u5DF2\u5C55\u5F00\uFF0C\u951A\u70B9\u548C\u522B\u540D\u5173\u7CFB\u65E0\u6CD5\u4FDD\u7559");
          node = node.resolve(doc);
          check(node, "YAML \u522B\u540D\u65E0\u6CD5\u89E3\u6790");
        }
        check(!ancestors.has(node), "\u4E0D\u652F\u6301\u5FAA\u73AF YAML \u522B\u540D");
        if (node?.anchor) warnings.push("YAML \u951A\u70B9\u540D\u79F0\u65E0\u6CD5\u4FDD\u7559");
        if (node?.tag) warnings.push("YAML \u663E\u5F0F\u6807\u7B7E\u5199\u6CD5\u65E0\u6CD5\u4FDD\u7559\uFF0C\u4EC5\u4FDD\u7559\u89E3\u6790\u540E\u7684\u503C\u548C\u57FA\u672C\u7C7B\u578B");
        if (YAML.isMap(node) || YAML.isSeq(node)) {
          emit({ type: YAML.isMap(node) ? "map" : "sequence", path }, node, key);
          ancestors.add(node);
          if (YAML.isMap(node)) {
            const keys = /* @__PURE__ */ new Map();
            for (const pair of node.items) {
              check(YAML.isScalar(pair.key) && typeof pair.key.value === "string", "\u4EC5\u652F\u6301\u5B57\u7B26\u4E32 YAML \u6620\u5C04\u952E\uFF1B\u590D\u6742\u952E\u6216\u975E\u5B57\u7B26\u4E32\u952E\u8BF7\u5148\u8F6C\u6362\u4E3A\u5B57\u7B26\u4E32");
              if (keys.has(pair.key.value)) warnings.push(`\u91CD\u590D\u952E ${propertyPath([...path, pair.key.value])}\uFF1A\u4F7F\u7528\u6700\u540E\u4E00\u4E2A\u503C`);
              keys.set(pair.key.value, pair);
            }
            for (const [name, pair] of keys) visit(pair.value, [...path, name], pair.key);
          } else {
            check(node.items.length <= 10001, "YAML \u6570\u7EC4\u6700\u591A\u652F\u6301 10001 \u4E2A\u5143\u7D20");
            node.items.forEach((item, index) => visit(item, [...path, index]));
          }
          ancestors.delete(node);
        } else {
          const value = node == null ? null : node.value;
          const type = scalarType(value);
          check(["string", "boolean", "number", "integer", "null"].includes(type), "\u4E0D\u652F\u6301\u8BE5 YAML \u6807\u91CF\u7C7B\u578B");
          emit({ type }, node, key);
          lines.push(`${propertyPath(path)}=${escapeProperty(scalarText(value))}`);
        }
      }
      visit(doc.contents, []);
      if (!preserveMetadata && doc.comment != null) {
        if (lines.length && lines.at(-1) !== "") lines.push("");
        lines.push(...doc.comment.split("\n").map(commentLine));
      }
      return { output: `${lines.join("\n")}
`, warnings: [...new Set(warnings)] };
    }
    function propertyTokens(raw, key = false) {
      const tokens = [];
      const controls = { n: "\n", r: "\r", t: "	", f: "\f" };
      for (let i = 0; i < raw.length; i++) {
        if (raw[i] !== "\\") {
          tokens.push({ char: raw[i], escaped: false });
          continue;
        }
        check(++i < raw.length, "Properties \u8F6C\u4E49\u4E0D\u5B8C\u6574");
        let char = raw[i];
        if (char === "u") {
          const code = raw.slice(i + 1, i + 5);
          check(/^[\da-fA-F]{4}$/.test(code), "Properties Unicode \u8F6C\u4E49\u5FC5\u987B\u662F \\u \u540E\u8DDF\u56DB\u4F4D\u5341\u516D\u8FDB\u5236");
          char = String.fromCharCode(parseInt(code, 16));
          i += 4;
        } else if (Object.hasOwn(controls, char)) char = controls[char];
        else if (key && char === "e") char = "";
        tokens.push({ char, escaped: true });
      }
      return tokens;
    }
    function parsePropertyPath(raw) {
      const tokens = propertyTokens(raw, true);
      const path = [];
      let i = 0;
      const is = (char) => tokens[i]?.char === char && !tokens[i].escaped;
      function name() {
        let part = "";
        while (i < tokens.length && !is(".") && !is("[")) {
          check(!is("]"), "Properties \u952E\u4E2D\u7684\u5B57\u9762\u65B9\u62EC\u53F7\u5FC5\u987B\u4F7F\u7528\u53CD\u659C\u6760\u8F6C\u4E49");
          part += tokens[i++].char;
        }
        path.push(part);
      }
      if (!is("[")) name();
      while (i < tokens.length) {
        if (is(".")) {
          i++;
          name();
        } else if (is("[")) {
          i++;
          let index = "";
          while (i < tokens.length && !is("]")) index += tokens[i++].char;
          check(is("]") && /^(0|[1-9]\d*)$/.test(index) && Number(index) <= 1e4, "Properties \u6570\u7EC4\u7D22\u5F15\u5FC5\u987B\u662F 0\uFF5E10000\uFF1B\u5B57\u9762\u65B9\u62EC\u53F7\u8BF7\u8F6C\u4E49");
          i++;
          path.push(Number(index));
          check(i === tokens.length || is(".") || is("["), "Properties \u6570\u7EC4\u7D22\u5F15\u540E\u7684\u952E\u8DEF\u5F84\u65E0\u6548");
        } else fail("Properties \u952E\u8DEF\u5F84\u65E0\u6548");
      }
      check(path.length > 0 && path.length <= 64, "Properties \u8DEF\u5F84\u5FC5\u987B\u5305\u542B 1\uFF5E64 \u5C42");
      return path;
    }
    function splitProperty(line) {
      let i = 0;
      while (i < line.length) {
        if (line[i] === "\\") {
          i += 2;
          continue;
        }
        if (/[ \t\f=:]/.test(line[i])) break;
        i++;
      }
      const key = line.slice(0, i);
      let cursor = i;
      while (/[ \t\f]/.test(line[cursor] || "\0")) cursor++;
      if (line[cursor] === "=" || line[cursor] === ":") cursor++;
      while (/[ \t\f]/.test(line[cursor] || "\0")) cursor++;
      return [key, propertyTokens(line.slice(cursor)).map((t) => t.char).join("")];
    }
    function typedProperty(value, type) {
      if (type === "string") return value;
      const trimmed = value.trim();
      if (type === "null") {
        check(["null", "~", ""].includes(trimmed), "null \u5143\u6570\u636E\u5BF9\u5E94\u7684\u5C5E\u6027\u503C\u5FC5\u987B\u4E3A null\u3001~ \u6216\u7A7A\u503C");
        return null;
      }
      if (type === "boolean") {
        check(/^(true|false)$/.test(trimmed), "\u5E03\u5C14\u7C7B\u578B\u5C5E\u6027\u503C\u5FC5\u987B\u4E3A true \u6216 false");
        return trimmed === "true";
      }
      if (type === "integer") {
        check(/^[+-]?\d+$/.test(trimmed), "\u6574\u6570\u7C7B\u578B\u5C5E\u6027\u503C\u65E0\u6548\uFF1B\u5982\u9700\u6587\u672C\uFF0C\u8BF7\u5C06\u5143\u6570\u636E type \u6539\u4E3A string");
        return BigInt(trimmed);
      }
      check(type === "number", "Properties \u5143\u6570\u636E\u5305\u542B\u672A\u77E5\u7684\u6807\u91CF\u7C7B\u578B");
      if (/^[+-]?\.inf$/i.test(trimmed)) return trimmed[0] === "-" ? -Infinity : Infinity;
      if (/^\.nan$/i.test(trimmed)) return NaN;
      check(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed) && Number.isFinite(Number(trimmed)), "\u6570\u503C\u7C7B\u578B\u5C5E\u6027\u503C\u65E0\u6548\uFF1B\u5982\u9700\u6587\u672C\uFF0C\u8BF7\u5C06\u5143\u6570\u636E type \u6539\u4E3A string");
      return Number(trimmed);
    }
    function propertiesToYaml(source) {
      const warnings = [];
      const doc = new YAML.Document();
      let root = null;
      let pendingComments = [];
      let pendingBlank = false;
      let pendingMeta = null;
      let metadataEnabled = false;
      let structureBudget = 0;
      const seen = /* @__PURE__ */ new Set();
      const lines = source.split(/\r\n|\n|\r/);
      function comments(meta = {}) {
        const result = {};
        const descriptors = meta.comments || [];
        check(Array.isArray(descriptors), "Properties \u6CE8\u91CA\u5143\u6570\u636E\u65E0\u6548");
        let required = 0;
        for (const item of descriptors) {
          check(Array.isArray(item) && COMMENT_FIELDS.includes(item[0]) && Number.isInteger(item[1]) && item[1] >= 0, "Properties \u6CE8\u91CA\u5143\u6570\u636E\u65E0\u6548");
          required += item[1];
        }
        check(required <= pendingComments.length, "Properties \u5143\u6570\u636E\u5F15\u7528\u7684\u6CE8\u91CA\u5DF2\u7F3A\u5931\uFF0C\u8BF7\u540C\u6B65\u66F4\u65B0\u6216\u5220\u9664 comments \u5B57\u6BB5");
        const ordinary = pendingComments.slice(0, pendingComments.length - required);
        let offset = ordinary.length;
        for (const [field, count] of descriptors) {
          result[field] = pendingComments.slice(offset, offset + count).join("\n");
          offset += count;
        }
        if (ordinary.length) result.commentBefore = [...ordinary, ...result.commentBefore === void 0 ? [] : [result.commentBefore]].join("\n");
        if (pendingBlank || meta.spaceBefore) result.spaceBefore = true;
        if (meta.keySpaceBefore) result.keySpaceBefore = true;
        pendingComments = [];
        pendingBlank = false;
        return result;
      }
      function apply(node, key, fields) {
        for (const name of ["commentBefore", "comment", "spaceBefore"]) if (fields[name] !== void 0) node[name] = fields[name];
        for (const [name, target] of [["keyCommentBefore", "commentBefore"], ["keyComment", "comment"], ["keySpaceBefore", "spaceBefore"]]) {
          if (fields[name] !== void 0) {
            if (key) key[target] = fields[name];
            else if (target !== "spaceBefore") node[target] = [node[target], fields[name]].filter((v) => v !== void 0).join("\n");
          }
        }
      }
      function container(type) {
        return type === "sequence" ? new YAML.YAMLSeq() : new YAML.YAMLMap();
      }
      function compatible(node, segment) {
        return typeof segment === "number" ? YAML.isSeq(node) : YAML.isMap(node);
      }
      function assign(path, value, fields, isContainer) {
        check(Array.isArray(path) && path.length <= 64 && path.every((part) => typeof part === "string" || Number.isInteger(part) && part >= 0 && part <= 1e4), "Properties \u5143\u6570\u636E\u8DEF\u5F84\u65E0\u6548");
        structureBudget += path.length + 1;
        check(structureBudget <= 2e5, "Properties \u7ED3\u6784\u8FC7\u5927\uFF0C\u8BF7\u51CF\u5C11\u5C5E\u6027\u6216\u5D4C\u5957\u5C42\u6570");
        if (path.length === 0) {
          check(isContainer, "Properties \u6839\u8282\u70B9\u4E0D\u80FD\u662F\u6807\u91CF");
          if (root) check(root.constructor === value.constructor, "Properties \u6839\u8282\u70B9\u7C7B\u578B\u51B2\u7A81");
          else root = value;
          apply(root, null, fields);
          return;
        }
        if (!root) root = container(typeof path[0] === "number" ? "sequence" : "map");
        let parent = root;
        for (let i = 0; i < path.length; i++) {
          const segment = path[i];
          check(compatible(parent, segment), `Properties \u8DEF\u5F84\u7C7B\u578B\u51B2\u7A81\uFF1A${propertyPath(path)}`);
          let child;
          let key;
          let pair;
          if (YAML.isMap(parent)) {
            pair = parent.items.find((item) => item.key.value === segment);
            key = pair?.key || new YAML.Scalar(segment);
            child = pair?.value;
          } else child = parent.items[segment];
          const final = i === path.length - 1;
          let next = child;
          if (final) {
            if (isContainer && child) {
              check(child.constructor === value.constructor, `Properties \u5BF9\u8C61\u4E0E\u6807\u91CF\u51B2\u7A81\uFF1A${propertyPath(path)}`);
            } else {
              check(!YAML.isCollection(child), `Properties \u5BF9\u8C61\u4E0E\u6807\u91CF\u51B2\u7A81\uFF1A${propertyPath(path)}`);
              next = value;
            }
            apply(next, key, fields);
          } else if (!child) next = container(typeof path[i + 1] === "number" ? "sequence" : "map");
          if (YAML.isMap(parent)) {
            if (pair) pair.value = next;
            else parent.items.push(new YAML.Pair(key, next));
          } else {
            if (segment > parent.items.length) {
              warnings.push("\u6570\u7EC4\u5B58\u5728\u7F3A\u5931\u7D22\u5F15\uFF0C\u5DF2\u7528 null \u586B\u5145");
              structureBudget += segment - parent.items.length;
              check(structureBudget <= 2e5, "Properties \u7A00\u758F\u6570\u7EC4\u8FC7\u5927\uFF0C\u8BF7\u51CF\u5C11\u7F3A\u5931\u7D22\u5F15");
            }
            while (parent.items.length < segment) parent.items.push(void 0);
            parent.items[segment] = next;
          }
          parent = next;
        }
      }
      for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
        let line = lines[lineIndex].replace(/^[ \t\f]+/, "");
        if (!line) {
          if (!metadataEnabled && pendingComments.length && !root && seen.size === 0) {
            doc.commentBefore = [doc.commentBefore, pendingComments.join("\n")].filter((value2) => value2 != null).join("\n\n");
            pendingComments = [];
            pendingBlank = false;
          } else if (!metadataEnabled && pendingComments.length) {
            if (lineIndex < lines.length - 1 && pendingComments.at(-1) !== "") pendingComments.push("");
          } else if (lineIndex < lines.length - 1) pendingBlank = true;
          continue;
        }
        if (line === META_HEADER) {
          metadataEnabled = true;
          continue;
        }
        if (/^[#!]/.test(line)) {
          if (metadataEnabled && line.startsWith("# @devdesk-comment ")) {
            let comment;
            try {
              comment = JSON.parse(line.slice("# @devdesk-comment ".length));
            } catch {
              fail("Properties \u8F6C\u4E49\u6CE8\u91CA\u4E0D\u662F\u6709\u6548 JSON");
            }
            check(typeof comment === "string" && !/[\r\n]/.test(comment), "Properties \u8F6C\u4E49\u6CE8\u91CA\u5FC5\u987B\u662F\u5355\u884C\u5B57\u7B26\u4E32");
            pendingComments.push(comment);
          } else if (metadataEnabled && line.startsWith(META_PREFIX)) {
            check(!pendingMeta, "Properties \u6807\u91CF\u5143\u6570\u636E\u540E\u7F3A\u5C11\u5C5E\u6027\u884C");
            let meta;
            try {
              meta = JSON.parse(line.slice(META_PREFIX.length));
            } catch {
              fail(`\u7B2C ${lineIndex + 1} \u884C Properties \u5143\u6570\u636E\u4E0D\u662F\u6709\u6548 JSON`);
            }
            check(meta && typeof meta === "object" && !Array.isArray(meta), "Properties \u5143\u6570\u636E\u5FC5\u987B\u662F\u5BF9\u8C61");
            const fields2 = comments(meta);
            if (meta.type === "document") {
              if (doc.commentBefore != null && fields2.commentBefore !== void 0) fields2.commentBefore = `${doc.commentBefore}

${fields2.commentBefore}`;
              apply(doc, null, fields2);
            } else if (["map", "sequence"].includes(meta.type)) assign(meta.path, container(meta.type), fields2, true);
            else {
              check(["string", "integer", "number", "boolean", "null"].includes(meta.type), "Properties \u5143\u6570\u636E type \u65E0\u6548");
              pendingMeta = { type: meta.type, fields: fields2 };
            }
          } else pendingComments.push(line.slice(1));
          continue;
        }
        while ((line.match(/\\+$/)?.[0].length || 0) % 2 === 1) {
          line = line.slice(0, -1);
          if (lineIndex + 1 >= lines.length) {
            warnings.push("\u6700\u540E\u4E00\u884C\u7684\u7EED\u884C\u53CD\u659C\u6760\u6CA1\u6709\u540E\u7EED\u5185\u5BB9\uFF0C\u5DF2\u79FB\u9664");
            break;
          }
          line += lines[++lineIndex].replace(/^[ \t\f]+/, "");
        }
        const [rawKey, value] = splitProperty(line);
        const path = parsePropertyPath(rawKey);
        const id = JSON.stringify(path);
        if (seen.has(id)) warnings.push(`\u91CD\u590D\u952E ${propertyPath(path)}\uFF1A\u4F7F\u7528\u6700\u540E\u4E00\u4E2A\u503C`);
        seen.add(id);
        const fields = pendingMeta?.fields || {};
        const extra = comments();
        const commentField = pendingMeta ? "commentBefore" : "keyCommentBefore";
        if (extra.commentBefore !== void 0) fields[commentField] = [fields[commentField], extra.commentBefore].filter((v) => v !== void 0).join("\n");
        if (extra.spaceBefore) fields[pendingMeta ? "spaceBefore" : "keySpaceBefore"] = true;
        const scalar = new YAML.Scalar(typedProperty(value, pendingMeta?.type || "string"));
        if (pendingMeta?.type === "number" && Number.isInteger(scalar.value)) scalar.minFractionDigits = 1;
        assign(path, scalar, fields, false);
        pendingMeta = null;
      }
      check(!pendingMeta, "Properties \u6807\u91CF\u5143\u6570\u636E\u540E\u7F3A\u5C11\u5C5E\u6027\u884C");
      if (pendingComments.length) doc.comment = [doc.comment, pendingComments.join("\n")].filter((v) => v != null).join("\n");
      doc.contents = root || new YAML.YAMLMap();
      warnings.unshift(metadataEnabled ? FORMAT_WARNING : "\u666E\u901A Properties \u7684\u503C\u6309\u5B57\u7B26\u4E32\u5904\u7406\uFF1B\u6807\u9898\u4E0E\u5C5E\u6027\u6CE8\u91CA\u4FDD\u7559\u4E3A\u72EC\u7ACB\u884C\uFF0C\u539F\u59CB\u6392\u7248\u4E0D\u4FDD\u8BC1\u9010\u5B57\u4E00\u81F4");
      return { output: doc.toString({ lineWidth: 0 }), warnings: [...new Set(warnings)] };
    }
    function config(p) {
      const mode = choice(p.mode, ["yaml-to-properties", "properties-to-yaml"], "\u914D\u7F6E\u8F6C\u6362\u6A21\u5F0F");
      const preserveMetadata = boolean(p.preserveMetadata, false, "\u4FDD\u7559\u8FD8\u539F\u4FE1\u606F");
      return mode === "yaml-to-properties" ? yamlToProperties(text(p.text), preserveMetadata) : propertiesToYaml(text(p.text));
    }
    function keyValueLines(source, name, trim = (value) => value.trim()) {
      return text(source, name, "").split(/\r\n|\n|\r/).flatMap((raw, index) => {
        const line = trim(raw);
        if (!line || line.startsWith("#")) return [];
        const separator = line.search(/[:=]/);
        check(separator > 0, `${name}\u7B2C ${index + 1} \u884C\u5FC5\u987B\u4F7F\u7528\u201C\u952E:\u503C\u201D\u6216\u201C\u952E=\u503C\u201D`);
        const key = trim(line.slice(0, separator));
        check(key.length > 0, `${name}\u7B2C ${index + 1} \u884C\u7F3A\u5C11\u952E`);
        return [[key, trim(line.slice(separator + 1))]];
      });
    }
    function shellQuote(value, shell) {
      check(!value.includes("\0"), "\u547D\u4EE4\u884C\u53C2\u6570\u4E0D\u80FD\u5305\u542B NUL \u5B57\u7B26");
      if (shell === "bash") return `'${value.replace(/'/g, `'\\''`)}'`;
      if (shell === "powershell") {
        check(!/[\u2018\u2019]/.test(value), "PowerShell \u5F2F\u5355\u5F15\u53F7\u5B9A\u754C\u8BED\u4E49\u6682\u4E0D\u652F\u6301\uFF0C\u8BF7\u9009\u62E9 Bash \u6216 HTTP Client");
        return `'${value.replace(/'/g, "''")}'`;
      }
      check(!/[\r\n]/.test(value), "cmd \u5355\u884C\u547D\u4EE4\u4E0D\u652F\u6301\u591A\u884C\u53C2\u6570\u6216\u8BF7\u6C42\u4F53\uFF0C\u8BF7\u9009\u62E9 PowerShell\u3001bash \u6216 .http");
      const argument = `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`;
      return argument.replace(/["&|<>()^%!]/g, (char) => `^${char}`);
    }
    function request(p) {
      if (p.mode === "import") return parseRequest(p);
      const imported = p.bodyPresent !== void 0;
      const bodyPresent = boolean(p.bodyPresent, false, "\u8BF7\u6C42\u4F53\u5B58\u5728\u6807\u8BB0");
      const suppliedMethod = text(p.method, "HTTP \u65B9\u6CD5", "GET");
      const method = imported ? suppliedMethod : suppliedMethod.toUpperCase();
      check(/^[!#$%&'*+.^_`|~\da-z-]+$/i.test(method), "HTTP \u65B9\u6CD5\u5305\u542B\u65E0\u6548\u5B57\u7B26");
      const format = choice(p.format, ["curl", "http"], "\u8BF7\u6C42\u683C\u5F0F", "curl");
      const shell = choice(p.shell, ["powershell", "cmd", "bash"], "\u7EC8\u7AEF\u7C7B\u578B", "powershell");
      let parsed;
      const rawUrl = text(p.url, "URL").trim();
      check(!/[\u0000-\u0020\u007f]/.test(rawUrl), "URL \u5305\u542B\u7A7A\u767D\u6216\u63A7\u5236\u5B57\u7B26\uFF0C\u8BF7\u5148\u8FDB\u884C URL \u7F16\u7801");
      try {
        parsed = new URL(rawUrl);
      } catch {
        fail("URL \u65E0\u6548\uFF0C\u8BF7\u63D0\u4F9B\u5B8C\u6574\u7684 http:// \u6216 https:// \u5730\u5740");
      }
      check(["http:", "https:"].includes(parsed.protocol), "URL \u4EC5\u652F\u6301 HTTP \u6216 HTTPS");
      parsed.hash = "";
      let url = imported ? rawUrl.split("#")[0] : parsed.href;
      const headers = keyValueLines(p.headers, "\u8BF7\u6C42\u5934", (value) => value.replace(/^[ \t]+|[ \t]+$/g, ""));
      for (const [key, value] of headers) {
        check(/^[!#$%&'*+.^_`|~\da-z-]+$/i.test(key), "\u8BF7\u6C42\u5934\u540D\u79F0\u65E0\u6548");
        check(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value), "\u8BF7\u6C42\u5934\u5305\u542B\u63A7\u5236\u5B57\u7B26");
      }
      const encode = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
      const query = keyValueLines(p.query, "\u67E5\u8BE2\u53C2\u6570").map(([key, value]) => `${encode(key)}=${encode(value)}`).join("&");
      if (query) url += `${url.includes("?") ? /[?&]$/.test(url) ? "" : "&" : "?"}${query}`;
      const body = text(p.body, "\u8BF7\u6C42\u4F53", "");
      if (format === "http") {
        const output = `${method} ${url}
${headers.map(([key, value]) => `${key}: ${value}`).join("\n")}${headers.length ? "\n" : ""}${imported && !bodyPresent && !body ? "" : `
${body}`}`;
        let restored;
        try {
          restored = parseRequest({ text: output, inputFormat: "http" }).request;
        } catch (error) {
          fail(`\u65E0\u6CD5\u65E0\u635F\u751F\u6210 HTTP Client\uFF1A${error.message}\uFF1B\u8BF7\u4FEE\u6539\u5185\u5BB9\u6216\u9009\u62E9 cURL`);
        }
        check(restored.body === body && restored.method === method, "\u8BF7\u6C42\u4F53\u5305\u542B HTTP Client \u5206\u9694\u7B26\u7B49\u7279\u6B8A\u8BED\u4E49\uFF0C\u8BF7\u9009\u62E9 cURL");
        return { output };
      }
      check(method !== "HEAD" || !body && !bodyPresent, "HEAD \u7684 --head \u5BFC\u51FA\u4E0D\u652F\u6301\u8BF7\u6C42\u4F53\uFF0C\u8BF7\u79FB\u9664\u8BF7\u6C42\u4F53\u6216\u9009\u62E9\u5176\u4ED6\u65B9\u6CD5");
      const args = method === "HEAD" ? ["--head", "--url", url] : ["--request", method, "--url", url];
      if (/[{}\[\]]/.test(url)) args.push("--globoff");
      for (const [key, value] of headers) args.push("--header", imported && !value ? `${key};` : `${key}: ${value}`);
      if (body || bodyPresent) args.push("--data-raw", body);
      const command = `${shell === "bash" ? "curl" : "curl.exe"} ${args.map((arg) => shellQuote(arg, shell)).join(" ")}`;
      return { output: shell === "powershell" ? `# \u5EFA\u8BAE PowerShell 7.3+ \u6807\u51C6\u539F\u751F\u547D\u4EE4\u53C2\u6570\u4F20\u9012\uFF1B5.1 / Legacy \u6A21\u5F0F\u5BF9\u5185\u5D4C\u53CC\u5F15\u53F7\u7684\u4F20\u9012\u53EF\u80FD\u4E0D\u540C\u3002
${command}` : command };
    }
    function finiteNumber(value, name) {
      check((typeof value === "number" || typeof value === "string") && String(value).trim() !== "" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(String(value).trim()), `${name}\u5FC5\u987B\u662F\u6709\u6548\u6570\u503C`);
      const result = Number(value);
      check(Number.isFinite(result), `${name}\u5FC5\u987B\u662F\u6709\u9650\u6570\u503C`);
      return result;
    }
    function dateText(date, timezone) {
      const get = (name) => date[`${timezone === "utc" ? "getUTC" : "get"}${name}`]();
      const year = get("FullYear");
      const formattedYear = year >= 0 && year <= 9999 ? String(year).padStart(4, "0") : `${year < 0 ? "-" : "+"}${String(Math.abs(year)).padStart(6, "0")}`;
      return `${formattedYear}-${String(get("Month") + 1).padStart(2, "0")}-${String(get("Date")).padStart(2, "0")} ${String(get("Hours")).padStart(2, "0")}:${String(get("Minutes")).padStart(2, "0")}:${String(get("Seconds")).padStart(2, "0")}`;
    }
    function time(p) {
      const mode = choice(p.mode, ["timestamp", "date", "duration"], "\u65F6\u95F4\u8F6C\u6362\u6A21\u5F0F");
      const unit = choice(p.unit, ["auto", "seconds", "milliseconds"], "\u65F6\u95F4\u5355\u4F4D", "auto");
      const timezone = choice(p.timezone, ["local", "utc"], "\u65F6\u533A", "local");
      if (mode === "duration") {
        const value = finiteNumber(p.value, "\u65F6\u957F");
        const seconds2 = unit === "seconds" ? value : value / 1e3;
        const result = { seconds: seconds2, minutes: seconds2 / 60, hours: seconds2 / 3600, days: seconds2 / 86400 };
        return { output: `${result.seconds} \u79D2
${result.minutes} \u5206\u949F
${result.hours} \u5C0F\u65F6
${result.days} \u5929`, ...result };
      }
      let date;
      if (mode === "timestamp") {
        const value = finiteNumber(p.value, "\u65F6\u95F4\u6233");
        const effectiveUnit = unit === "auto" ? String(Math.trunc(Math.abs(value))).length <= 10 ? "seconds" : "milliseconds" : unit;
        const milliseconds2 = effectiveUnit === "seconds" ? value * 1e3 : value;
        check(Number.isFinite(milliseconds2) && Math.abs(milliseconds2) <= 864e13, "\u65F6\u95F4\u6233\u8D85\u51FA\u652F\u6301\u7684\u65E5\u671F\u8303\u56F4");
        date = new Date(milliseconds2);
      } else {
        const input = text(p.value, "\u65E5\u671F\u65F6\u95F4").trim();
        const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(input);
        check(match, "\u65E5\u671F\u683C\u5F0F\u5FC5\u987B\u4E3A yyyy-MM-dd HH:mm:ss");
        const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
        date = /* @__PURE__ */ new Date(0);
        if (timezone === "utc") {
          date.setUTCFullYear(year, month - 1, day);
          date.setUTCHours(hour, minute, second, 0);
        } else {
          date.setFullYear(year, month - 1, day);
          date.setHours(hour, minute, second, 0);
        }
        check(dateText(date, timezone) === input, "\u65E5\u671F\u4E0D\u5B58\u5728\u6216\u8D85\u51FA\u6709\u6548\u8303\u56F4\uFF08\u8BF7\u68C0\u67E5\u95F0\u5E74\u3001\u6708\u4EFD\u3001\u65F6\u95F4\u548C\u672C\u5730\u590F\u4EE4\u65F6\uFF09");
      }
      check(Number.isFinite(date.getTime()), "\u65E5\u671F\u65E0\u6548");
      const milliseconds = date.getTime();
      const seconds = milliseconds / 1e3;
      return { output: mode === "timestamp" ? dateText(date, timezone) : String(unit === "milliseconds" ? milliseconds : seconds), milliseconds, seconds, iso: date.toISOString(), timezone };
    }
    function codec(p) {
      const mode = choice(p.mode, ["url-encode", "url-decode", "base64-encode", "base64-decode"], "\u7F16\u7801\u6A21\u5F0F");
      const input = text(p.text);
      if (mode === "base64-encode") return { output: Buffer.from(input, "utf8").toString("base64") };
      if (mode === "base64-decode") return { output: utf8(bytes(input, "base64", "\u8F93\u5165")) };
      try {
        return { output: mode === "url-encode" ? encodeURIComponent(input) : decodeURIComponent(input) };
      } catch {
        fail(mode === "url-decode" ? "URL \u89E3\u7801\u5931\u8D25\uFF1A\u767E\u5206\u53F7\u8F6C\u4E49\u6216 UTF-8 \u7F16\u7801\u65E0\u6548" : "URL \u7F16\u7801\u5931\u8D25\uFF1A\u8F93\u5165\u5305\u542B\u65E0\u6548\u7684 Unicode \u5B57\u7B26");
      }
    }
    function regex(p) {
      const pattern = text(p.pattern, "\u6B63\u5219\u8868\u8FBE\u5F0F");
      const flags = text(p.flags, "\u6B63\u5219\u6807\u5FD7", "");
      const input = text(p.text);
      let expression;
      try {
        expression = new RegExp(pattern, flags);
      } catch (error) {
        fail(`\u6B63\u5219\u8868\u8FBE\u5F0F\u6216\u6807\u5FD7\u65E0\u6548\uFF1A${error.message}`);
      }
      const matches = [];
      let match;
      let truncated = false;
      while ((match = expression.exec(input)) !== null) {
        if (matches.length === 2e3) {
          truncated = true;
          break;
        }
        matches.push({ value: match[0], index: match.index, groups: match.slice(1).map((value) => value ?? null), ...match.groups ? { namedGroups: match.groups } : {} });
        if (!expression.global) break;
        if (match[0] === "") {
          const unicode = expression.unicode || expression.unicodeSets;
          const point = input.codePointAt(expression.lastIndex);
          expression.lastIndex += unicode && point > 65535 ? 2 : 1;
        }
      }
      return { matches, total: matches.length, truncated };
    }
    function diff(p) {
      const ignoreWhitespace = boolean(p.ignoreWhitespace, false, "\u5FFD\u7565\u884C\u9996\u5C3E\u7A7A\u767D");
      const parts = diffLines(text(p.before, "\u539F\u59CB\u6587\u672C"), text(p.after, "\u4FEE\u6539\u540E\u6587\u672C"), { ignoreWhitespace }).map((part) => ({ value: part.value, count: part.count, ...part.added ? { added: true } : {}, ...part.removed ? { removed: true } : {} }));
      return { parts, added: parts.reduce((sum, part) => sum + (part.added ? part.count : 0), 0), removed: parts.reduce((sum, part) => sum + (part.removed ? part.count : 0), 0) };
    }
    var actions = { hash, cipher, rsaGenerate, rsa, jwt, password, config, request, time, codec, regex, diff, cron, sql, textBatch, structuralDiff };
    async function dispatch2(action, p = {}) {
      check(typeof action === "string" && Object.hasOwn(actions, action), "\u672A\u77E5\u5DE5\u5177\u64CD\u4F5C");
      check(p !== null && typeof p === "object" && !Array.isArray(p), "\u5DE5\u5177\u53C2\u6570\u5FC5\u987B\u662F\u5BF9\u8C61");
      try {
        return await actions[action](p);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(/[\u3400-\u9fff]/.test(message) ? message : `\u5904\u7406\u5931\u8D25\uFF1A${message}`);
      }
    }
    module2.exports = { dispatch: dispatch2 };
  }
});

// src/devdesk/core-worker.cjs
var { parentPort, workerData } = require("node:worker_threads");
var { dispatch } = require_core();
Promise.resolve().then(() => dispatch(workerData.action, workerData.payload)).then(
  (result) => parentPort.postMessage({ result }),
  (error) => parentPort.postMessage({ error: error.message || String(error) })
);
