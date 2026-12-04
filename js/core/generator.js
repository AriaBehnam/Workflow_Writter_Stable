/* Turns the editor state into an AGILOX workflow object and collects warnings ("Checks").
   Pure functions: no DOM access, so it can be tested with Node.
   Every choice is looked up in WF.registry, so entries added by packs are written too. */
(function (root) {
  "use strict";
  const WF = (root.WF = root.WF || {});
  const req = (p) => (typeof require === "function" ? require(p) : null);
  const R = WF.registry || req("./registry.js");
  const J = WF.json || req("./json.js");
  const S = WF.schema || req("./schema.js");
  const { list, one, isNumeric, num, duplicateKeys, parseLooseJson } = J;

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  // Request body key of the current workflow: "data", or "post" for older AGILOX versions.
  let workflowBodyKey = "data";

  /* ---------- variables ---------- */

  function cleanVarName(name) {
    return String(name || "").trim().replace(/^@+/, "").replace(/\s+/g, "_");
  }

  /** @NAME;Description;type[;extra] */
  function varDeclaration(v) {
    const extra = String(v.extra || "").trim();
    return "@" + cleanVarName(v.name) + ";" + String(v.desc || "").trim() + ";" + v.type + (extra ? ";" + extra : "");
  }

  /* ---------- variables and mapping lookups typed into text fields ---------- */

  // @NAME or @NAME.path, optionally with its declaration: @NAME;Description;type[;extra]  (also inside {{ }})
  const VAR_TOKEN = /(^|[^A-Za-z0-9_])@([A-Za-z_][A-Za-z0-9_]*)((?:\.[A-Za-z0-9_]+)*)((?:;[^;"\n@{}]*){0,3})/g;
  // @MAPPING;group;key — the key may itself be a variable, e.g. @MAPPING;BYPASS_LOGIN;@ORDER.serialnumber
  const MAPPING_TOKEN = /@MAPPING;([^;"\s@{}]+)(?:;(@?[A-Za-z0-9_.-]+))?/g;
  // Not user content: ids, labels and hints stored with typed items.
  const SKIP_KEYS = new Set(["uid", "varUid", "gotoUid", "label", "placeholder", "options", "hint"]);
  // Lookups, not values: not listed as used variables.
  const UNLISTED = ["MAPPING", "BARCODE"];

  /** Names of special variables: the manual's reserved names plus registered ones (e.g. from a pack). */
  function specialNames() {
    const names = new Set(S.RESERVED_VAR_NAMES);
    R.all("SPECIAL_VARS").forEach((v) => names.add(v.value.replace(/^@/, "").split(/[.;]/)[0].toUpperCase()));
    return names;
  }

  /** Call fn(text, where, field, parent) for every text that is written into the workflow.
      Skips switched-off options, unused alternatives and ids / labels. */
  function walkStrings(state, fn) {
    const visit = (v, where, field, parent) => {
      if (typeof v === "string") {
        if (v.includes("@")) fn(v, where, field, parent);
      } else if (Array.isArray(v)) {
        v.forEach((x) => visit(x, where, field, parent));
      } else if (v && typeof v === "object") {
        if (v.on === false) return; // switched-off option: not written, so not used
        Object.keys(v).forEach((k) => {
          if (SKIP_KEYS.has(k)) return;
          if (k === "data" && v.dataMode === "raw") return;
          if (k === "raw" && v.dataMode !== "raw") return;
          if (k === "expr" && v.mode !== "expression") return; // target text of an unused mode
          // keys of "start workflow" variables belong to the other workflow
          if (k === "wfVars") return visit((v.wfVars || []).map((p) => p.v), where, "wfVars", v);
          visit(v[k], where, k, v);
        });
      }
    };
    visit(state.meta, "Workflow");
    visit(state.order, "Order");
    (state.actions || []).forEach((a, i) => visit(a, "Action " + i));
  }

  /** Every @VARIABLE written in a text field (requests, notifications, attributes …).
      Returns [{ name, special, hint, desc, type, where: ["Action 0", …] }].
      Special variables keep their path (e.g. ORDER.serialnumber); @MAPPING and @BARCODE are left out. */
  function scanVariables(state) {
    const specials = specialNames();
    const uses = new Map();
    walkStrings(state, (text, where) => {
      for (const m of text.matchAll(VAR_TOKEN)) {
        const name = m[2];
        const special = specials.has(name.toUpperCase());
        if (special && UNLISTED.includes(name.toUpperCase())) continue;
        const key = special ? name + m[3] : name;
        let u = uses.get(key);
        if (!u) {
          const def = special && (R.find("SPECIAL_VARS", "@" + key) || R.find("SPECIAL_VARS", "@" + name));
          u = { name: key, special, hint: def ? def.hint : "", desc: "", type: "", where: [] };
          uses.set(key, u);
        }
        if (!special) {
          const parts = m[4].split(";").slice(1).map((s) => s.trim());
          if (parts[0] && !u.desc) u.desc = parts[0];
          if (parts[1] && !u.type) u.type = parts[1];
        }
        if (!u.where.includes(where)) u.where.push(where);
      }
    });
    return [...uses.values()];
  }

  /** What a looked-up value is used for, from the field it is written in. */
  function mappingPurpose(field, parent) {
    const kind = parent && parent.kind;
    if (field === "uri") return "URL of the web service";
    if (kind === "toggle_on" || kind === "toggle_off") return "toggle name";
    if (kind === "barrier_active" || kind === "barrier_inactive") return "barrier name";
    if (["stations", "areas", "mixed", "expr"].includes(field)) return "target (station / station area)";
    if (field === "toggleName") return "toggle name";
    if (field === "text") return "notification text";
    if (field === "raw" || field === "v") return "value sent in the request";
    if (field === "io") return "AGILOX IO name";
    return "value";
  }

  /** What a variable key means for the number of entries needed. */
  function mappingKeyNote(key) {
    const k = key.replace(/^@/, "").toUpperCase();
    if (k === "SERIALNUMBER" || k === "ORDER.SERIALNUMBER") return "one entry per vehicle serial number";
    if (k === "BARCODE") return "one entry per barcode value";
    if (k === "CURRENT_STATION") return "one entry per station";
    return "one entry per value of " + key;
  }

  /** Every @MAPPING;group;key lookup. Returns
      [{ token, group, key, dynamic, keyNote, purposes: [...], where: [...] }]. */
  function scanMappings(state) {
    const uses = new Map();
    walkStrings(state, (text, where, field, parent) => {
      for (const m of text.matchAll(MAPPING_TOKEN)) {
        const group = m[1];
        const key = m[2] || "";
        const token = "@MAPPING;" + group + (key ? ";" + key : "");
        let u = uses.get(token);
        if (!u) {
          const dynamic = key.startsWith("@");
          u = { token, group, key, dynamic, keyNote: dynamic ? mappingKeyNote(key) : "", purposes: [], where: [] };
          uses.set(token, u);
        }
        const purpose = mappingPurpose(field, parent);
        if (!u.purposes.includes(purpose)) u.purposes.push(purpose);
        if (!u.where.includes(where)) u.where.push(where);
      }
    });
    return [...uses.values()];
  }

  /** A number, or a variable (e.g. "@PRIORITY" or "@REPEAT;Repeats;list;1,2,5"). */
  function numOrVar(v, w, where) {
    const s = String(v == null ? "" : v).trim();
    if (isNumeric(s)) return Number(s);
    if (!s.startsWith("@")) w.push(where + ": enter a number or a variable such as @PRIORITY.");
    return s;
  }

  /* ---------- typed values (see schema.js) ---------- */

  function buildTypedValue(item, w, where) {
    switch (item.type) {
      case "bool":
        return !!item.bool;
      case "number":
        if (!isNumeric(item.value)) w.push(where + ": enter a number.");
        return num(item.value);
      case "string":
      case "enum":
        return String(item.value == null ? "" : item.value);
      case "opnumber": {
        if (item.op === "range") {
          if (!isNumeric(item.value) || !isNumeric(item.value2)) w.push(where + ": the range needs two numbers.");
          return String(item.value).trim() + " - " + String(item.value2).trim();
        }
        if (!isNumeric(item.value)) w.push(where + ": enter a number.");
        return (item.op || "") + String(item.value).trim();
      }
      case "list":
        return list(item.names);
      case "listOne":
        return one(list(item.names));
      case "numListOne":
        return one(list(item.names).map(num));
      case "semaphore": {
        const names = list(item.names);
        if (names.length < 2) return names[0] || "";
        const o = {};
        names.forEach((n, i) => (o[String(i)] = n));
        return o;
      }
      case "json": {
        const res = parseLooseJson(item.json);
        if (!res.ok) {
          w.push(where + ": not valid JSON (" + res.error + ").");
          return String(item.json || "");
        }
        if (res.value === undefined) w.push(where + ": the JSON value is empty.");
        return res.value === undefined ? {} : res.value;
      }
      case "condition":
        return buildCondition(item.cond, w, where);
      case "request":
        return buildRequest(item.req, w, where);
      case "fields":
        return buildFields(item, w, where);
      case "stationTarget":
        return { [item.tkey || "station"]: one(list(item.names)) };
      case "indexedNumbers": {
        const o = {};
        list(item.names).forEach((n, i) => (o[String(i)] = num(n)));
        return o;
      }
      case "boolMap": {
        const o = {};
        duplicateKeys(item.rows, (r) => r.key).forEach((k) => w.push(where + ": '" + k + "' is used twice; only the last one is kept."));
        (item.rows || []).forEach((r) => {
          const k = String(r.key || "").trim();
          if (k) o[k] = !!r.val;
        });
        return o;
      }
      case "pairs":
        return pairsToObject(item.pairs, w, where);
      case "coordinates":
        return (item.rows || []).map((r) => {
          const c = { x: num(r.x), y: num(r.y) };
          if (String(r.angle || "").trim()) c.angle = num(r.angle);
          if (!isNumeric(r.x) || !isNumeric(r.y)) w.push(where + ": x and y must be numbers.");
          return c;
        });
      case "time": {
        const o = { timespan: parseSpans(item.spans, w, where).map(([start, end]) => ({ start, end })) };
        if (item.days && item.days.length) o.dayofweek = item.days.slice().sort();
        return o;
      }
      case "schedule": {
        const o = {};
        Object.keys(item.sched || {}).sort().forEach((day) => {
          const spans = parseSpans(item.sched[day], w, where + " › day " + day);
          if (spans.length) o[day] = spans;
        });
        return o;
      }
      case "expression": {
        // 10.6.10: the same rules as a condition, written as a list of {type, value}
        const cond = buildCondition(item.cond, w, where);
        const out = cond.operator === "or" ? [{ type: "operator", value: "or" }] : [];
        Object.keys(cond).forEach((k) => k !== "operator" && out.push({ type: k, value: cond[k] }));
        return out;
      }
      case "surrogate":
        // false / true / a text / a station target
        if (item.smode === "true") return true;
        if (item.smode === "text") return String(item.value == null ? "" : item.value);
        if (item.smode === "station") return { station: one(list(item.names)) };
        return false;
      case "permitted": {
        const o = {};
        duplicateKeys(item.rows, (r) => r.family).forEach((k) => w.push(where + ": vehicle family " + k + " is used twice; only the last one is kept."));
        (item.rows || []).forEach((r) => (o[String(r.family)] = list(r.types)));
        return o;
      }
      case "ioOutput":
        return buildIoRequest(item, w, where);
      case "active":
        return item.activeMode === "request" ? { request: buildRequest(item.req, w, where) } : { agiloxio: buildIoRequest(item, w, where) };
      default:
        return String(item.value == null ? "" : item.value);
    }
  }

  /** Sub-fields of a structured value; keys may be paths like "coordinate.x". */
  function buildFields(item, w, where) {
    const out = {};
    (item.f || []).forEach((sub) => {
      if (sub.optional && isEmptyValue(sub)) return;
      const value = sub.numIfPlain && !sub.op && isNumeric(sub.value) ? Number(sub.value) : buildTypedValue(sub, w, where + " › " + sub.key);
      const path = String(sub.key).split(".");
      let node = out;
      path.slice(0, -1).forEach((p) => (node = node[p] = node[p] || {}));
      node[path[path.length - 1]] = value;
    });
    if (!Object.keys(out).length && "emptyValue" in item) return item.emptyValue;
    return out;
  }

  function isEmptyValue(sub) {
    if (sub.type === "bool") return !sub.bool;
    if (["list", "listOne", "numListOne", "semaphore", "stationTarget", "indexedNumbers"].includes(sub.type)) return !list(sub.names).length;
    return !String(sub.value == null ? "" : sub.value).trim();
  }

  /** "07:00-12:00, 13:00-17:00" -> [["07:00","12:00"], ["13:00","17:00"]] */
  function parseSpans(text, w, where) {
    const spans = [];
    list(text).forEach((s) => {
      const m = s.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
      if (m) spans.push([m[1].padStart(5, "0"), m[2].padStart(5, "0")]);
      else w.push(where + ": '" + s + "' is not a timespan like 07:00-12:00.");
    });
    return spans;
  }

  /** AGILOX IO request (10.10): set outputs by number, or commands from the database. */
  function buildIoRequest(item, w, where) {
    if (item.ioMode === "text") {
      const t = String(item.io || "").trim();
      if (!t) w.push(where + ": enter the AGILOX IO request, e.g. @MAPPING;Commands;@PALLETIZER.");
      const name = String(item.ioName || "").trim();
      return name ? { [name]: t } : t;
    }
    const io = String(item.io || "").trim();
    if (!io) w.push(where + ": enter the AGILOX IO name from the database.");
    const mode = item.ioMode === "command" ? "command" : "output";
    const rows = (item.ioRows || []).filter((r) => String(r.key || "").trim());
    if (!rows.length) w.push(where + ": add at least one " + mode + ".");
    duplicateKeys(rows, (r) => r.key).forEach((k) => w.push(where + ": " + mode + " " + k + " is used twice; only the last one is kept."));
    const body = {};
    rows.forEach((r) => (body[String(r.key).trim()] = mode === "output" ? 1 : !!r.val));
    return { [io || "io_name"]: { [mode]: body } };
  }

  /** Extra attributes of an object (lists "ATTR.<kind>"). */
  function applyExtras(holder, out, w, where) {
    (holder.extras || []).forEach((item) => {
      const key = String(item.key || "").trim();
      if (!key) return;
      if (has(out, key)) w.push(where + ": attribute '" + key + "' replaces a value set above.");
      out[key] = buildTypedValue(item, w, where + " › " + key);
    });
  }

  /* ---------- request ---------- */

  function pairsToObject(pairs, w, where) {
    const out = {};
    (pairs || []).forEach((p) => {
      const k = String(p.k || "").trim();
      if (k) out[k] = p.v == null ? "" : String(p.v);
    });
    duplicateKeys(pairs, (p) => p.k).forEach((k) => w.push(where + ": key '" + k + "' is used twice; only the last one is kept."));
    return out;
  }

  function buildRequest(r, w, where) {
    const out = {};
    const uri = String(r.preset || r.uri || "").trim();
    if (!uri || uri === "http://" || uri === "https://") w.push(where + ": the request needs a URI.");
    out.uri = uri;
    const headers = pairsToObject(r.headers, w, where + " › headers");
    if (Object.keys(headers).length) out.headers = headers;
    // no method chosen: not written (the vehicle uses post)
    if (r.method === "get" || r.method === "post") out.method = r.method;
    if (r.timeout && r.timeout.on) out.timeout = num(r.timeout.value);
    if (r.interval && r.interval.on) out.interval = num(r.interval.value);
    // The body key is "data"; older AGILOX versions use "post": per request, or the workflow's switch.
    const bodyKey = r.bodyKey || workflowBodyKey;
    if (r.dataMode === "raw") {
      const res = parseLooseJson(r.raw);
      if (!res.ok) {
        w.push(where + ": the raw data is not valid JSON (" + res.error + ").");
        out[bodyKey] = String(r.raw || "").trim();
      } else if (res.value !== undefined) {
        out[bodyKey] = res.value;
      }
    } else {
      const data = pairsToObject(r.data, w, where + " › data");
      if (Object.keys(data).length) out[bodyKey] = data;
    }
    if (r.json) out.json = true;
    if (r.surrogate && r.surrogate.on) out.surrogate = buildTypedValue(r.surrogate, w, where + " › surrogate");
    applyExtras(r, out, w, where);
    return out;
  }

  /* ---------- conditions ---------- */

  function buildToggles(item, w, where) {
    const names = list(item.names);
    if (!names.length) w.push(where + ": " + item.kind + " needs at least one toggle name.");
    if (names.length === 1) return names[0];
    if (item.or) {
      const o = {};
      names.forEach((n, i) => (o[String(i)] = n));
      o.operator = "or";
      return o;
    }
    return names;
  }

  function buildIo(item, w, where) {
    if (item.ioMode === "text") {
      const t = String(item.ioText || "").trim();
      if (!t) w.push(where + ": enter the AGILOX IO text, e.g. @MAPPING;IO;@SOURCE.");
      const name = String(item.io || "").trim();
      return name ? { [name]: t } : t;
    }
    const io = String(item.io || "").trim();
    if (!io) w.push(where + ": AGILOX IO condition needs the IO name from the database.");
    const mode = item.ioMode === "state" ? "state" : "input";
    const entries = (item.ioEntries || []).filter((e) => String(e.key || "").trim());
    if (!entries.length) w.push(where + ": AGILOX IO condition needs at least one " + (mode === "input" ? "signal number." : "state name."));
    duplicateKeys(entries, (e) => e.key).forEach((k) => w.push(where + ": AGILOX IO " + (mode === "input" ? "signal " : "state ") + k + " is used twice; only the last one is kept."));
    const body = {};
    if (mode === "input" && item.ioOr && entries.length > 1) body.operator = "or";
    entries.forEach((e) => {
      const key = String(e.key).trim();
      if (mode === "input") {
        if (!/^\d+$/.test(key)) w.push(where + ": AGILOX IO input '" + key + "' must be a signal number, e.g. 0.");
        body[key] = e.val ? 1 : 0; // input signals are 1 (high) / 0 (low)
      } else {
        body[key] = !!e.val; // states are true / false
      }
    });
    return { [io || "io_name"]: { [mode]: body } };
  }

  function buildConditionValue(item, w, where) {
    const here = where + " › " + item.kind;
    if (item.type === "toggles") return buildToggles(item, w, here);
    if (item.type === "io") return buildIo(item, w, here);
    return buildTypedValue(item, w, here);
  }

  function buildCondition(cond, w, where) {
    const out = {};
    if (cond.operator === "or") out.operator = "or";
    const items = cond.items || [];
    if (!items.length) w.push(where + ": the condition is empty; add at least one rule.");
    items.forEach((item) => {
      const key = (item.neg ? "!" : "") + item.kind;
      if (has(out, key)) w.push(where + ": '" + key + "' is used twice; only the last one is kept (JSON keys must be unique).");
      out[key] = buildConditionValue(item, w, where);
    });
    return cond.wrap ? { condition: out } : out;
  }

  /* ---------- targets ---------- */

  function buildTargetBase(target, ctx, w, where) {
    switch (target.mode) {
      case "stations": {
        const s = list(target.stations);
        if (!s.length) w.push(where + ": enter at least one station.");
        return { station: one(s) };
      }
      case "areas": {
        const a = list(target.areas);
        if (!a.length) w.push(where + ": enter at least one station area.");
        return { stationarea: one(a) };
      }
      case "stationorarea": {
        const m = list(target.mixed);
        if (!m.length) w.push(where + ": enter at least one station or station area.");
        const out = { stationorarea: one(m) };
        if (target.sequential) out.sort = "sequential";
        return out;
      }
      case "variable": {
        const v = ctx.vars.find((x) => x.uid === target.varUid);
        if (!v) {
          w.push(where + ": pick a variable for the target (define it under Variables).");
          return { station: "@SOURCE;Source;station" };
        }
        // The key is chosen with "Write as", or follows the variable type (station / stationarea).
        if (target.varKey) return { [target.varKey]: varDeclaration(v) };
        const t = R.find("VAR_TYPES", v.type);
        if (!t || !t.targetKey) {
          w.push(where + ": variable @" + cleanVarName(v.name) + " has type '" + v.type + "', which cannot be used as a target.");
          return { station: varDeclaration(v) };
        }
        return { [t.targetKey]: varDeclaration(v) };
      }
      case "barcode":
        return { station: "@BARCODE" };
      case "expression": {
        const e = String(target.expr || "").trim();
        if (!e) w.push(where + ": enter a target expression such as @REQUEST.");
        return e;
      }
      default:
        // "attributes only": the target is built from attributes alone, e.g. a coordinate
        return {};
    }
  }

  function buildTarget(target, ctx, w, where) {
    const out = buildTargetBase(target, ctx, w, where);
    if (target.extras && target.extras.length) {
      if (typeof out === "string") w.push(where + ": target attributes are ignored for an expression target.");
      else applyExtras(target, out, w, where + " › target");
    }
    return out;
  }

  /* ---------- events ---------- */

  function buildHandler(ev, scope, ctx, w, where) {
    switch (ev.kind) {
      case "method": {
        const def = R.find("METHODS", ev.method);
        if (def && def.actionOnly && scope === "order") w.push(where + ": " + ev.method + " can only be used in an action event.");
        if (def && def.onlyEvent && ev.name !== def.onlyEvent) w.push(where + ": " + ev.method + " can only be used in the " + def.onlyEvent + " event.");
        if (ev.method === "action_goto") {
          const idx = ctx.actions.findIndex((a) => a.uid === ev.gotoUid);
          if (idx < 0) {
            w.push(where + ": choose the action to jump to.");
            return "action_goto0";
          }
          return "action_goto" + idx;
        }
        return ev.method;
      }
      case "notification":
        if (!String(ev.text || "").trim()) w.push(where + ": the notification text is empty.");
        return { notification: String(ev.text || "") };
      case "toggle": {
        const name = String(ev.toggleName || "").trim();
        if (!name) w.push(where + ": enter the toggle name.");
        return { [ev.toggleOn ? "toggle_on" : "toggle_off"]: name };
      }
      case "workflow": {
        if (!isNumeric(ev.wfId)) w.push(where + ": the workflow to start needs a numeric id.");
        const wf = { id: num(ev.wfId) };
        const vars = {};
        duplicateKeys(ev.wfVars, (p) => String(p.k || "").trim().replace(/^@?/, "@")).forEach((k) => w.push(where + ": variable " + k + " is used twice; only the last one is kept."));
        (ev.wfVars || []).forEach((p) => {
          const k = String(p.k || "").trim();
          if (k) vars[k.startsWith("@") ? k : "@" + k] = String(p.v == null ? "" : p.v);
        });
        if (Object.keys(vars).length) wf.variables = vars;
        return { workflow: wf };
      }
      case "request":
        return { request: buildRequest(ev.request, w, where) };
      default: {
        // typed reaction (e.g. added by a pack): type + optional wrap key are stored on the event
        const value = buildTypedValue(ev, w, where);
        return ev.wrap ? { [ev.wrap]: value } : value;
      }
    }
  }

  /** The event's reaction, merged with its further reactions (e.g. request + workflow). */
  function buildReactions(ev, scope, ctx, w, where) {
    const first = buildHandler(ev, scope, ctx, w, where);
    if (!ev.more || !ev.more.length) return first;
    if (typeof first !== "object" || first === null || Array.isArray(first)) {
      w.push(where + ": a method cannot be combined with other reactions; only the method is written.");
      return first;
    }
    const out = Object.assign({}, first);
    ev.more.forEach((m) => {
      const r = buildHandler(Object.assign({}, m, { name: ev.name }), scope, ctx, w, where);
      if (typeof r !== "object" || r === null || Array.isArray(r)) return w.push(where + ": a method cannot be combined with other reactions.");
      Object.keys(r).forEach((k) => {
        if (has(out, k)) w.push(where + ": two reactions write '" + k + "'; only the last one is kept.");
        out[k] = r[k];
      });
    });
    return out;
  }

  function buildEvents(events, scope, action, ctx, w, where) {
    const out = {};
    (events || []).forEach((ev) => {
      const def = R.find("EVENTS", ev.name);
      const here = where + " › event " + ev.name;
      if (def && def.scope !== "both" && def.scope !== scope) {
        w.push(here + ": this event is only valid in " + (def.scope === "order" ? "the order" : "an action") + ".");
      }
      if (def && def.requiresAction && action && action.type !== def.requiresAction) {
        w.push(here + ": only fires in a " + def.requiresAction + " action.");
      }
      if (def && def.requiresAttr && action && !(action.extras || []).some((x) => x.key === def.requiresAttr)) {
        w.push(here + ": only fires when the action has " + def.requiresAttr + ".");
      }
      if (has(out, ev.name)) w.push(here + ": defined twice; only the last one is kept.");
      out[ev.name] = buildReactions(ev, scope, ctx, w, here);
    });
    return out;
  }

  /* ---------- actions ---------- */

  function buildBarcode(bc, isPickup, w, where) {
    const out = {};
    if (isPickup) {
      if (bc.light) out.light = true;
      if (bc.crop && bc.crop.on) {
        out.crop = { width: num(bc.crop.width), height: num(bc.crop.height), left: num(bc.crop.left), top: num(bc.crop.top) };
      }
    }
    if (bc.type) out.type = bc.type;
    applyExtras(bc, out, w, where + " › barcode");
    return Object.keys(out).length ? out : true;
  }

  function buildAction(a, index, ctx, w) {
    const where = "Action " + index + " (" + a.type + ")";
    const def = R.find("ACTION_TYPES", a.type);
    const needsTarget = def ? !!def.needsTarget : !!a.needsTarget;
    const out = {};
    const comment = String(a.comment || "").trim();
    if (comment) out.comment = comment;
    out.action = a.type;
    if (a.type === "wait" && String(a.time == null ? "" : a.time).trim() !== "") out.time = numOrVar(a.time, w, where + " › time");
    const targetOn = "targetOn" in a ? a.targetOn : needsTarget;
    if (targetOn) out.target = buildTarget(a.target, ctx, w, where);
    else if (needsTarget) w.push(where + ": " + a.type + " needs a target (manual 10.7). Turn on Target and choose the station.");
    if (a.ignoreBarrier.on) {
      const b = list(a.ignoreBarrier.value);
      if (!b.length) w.push(where + ": enter at least one barrier name to ignore.");
      out.ignore_barrier = b;
    }
    if (a.request.on) out.request = buildRequest(a.request.req, w, where + " › request");
    if (a.skip.on) out.action_skip = buildCondition(a.skip.cond, w, where + " › action_skip");
    if (a.skip2.on) out.action_skip2 = buildCondition(a.skip2.cond, w, where + " › action_skip2");
    if (a.maxSpeed.on) out.max_speed = numOrVar(a.maxSpeed.value, w, where + " › max_speed");
    if (a.retry.on) out.retry = numOrVar(a.retry.value, w, where + " › retry");
    if (a.maxRetries.on) out.max_retries = numOrVar(a.maxRetries.value, w, where + " › max_retries");
    if (a.events.length) out.event = buildEvents(a.events, "action", a, ctx, w, where);
    if (a.barcode.on) out.barcode = buildBarcode(a.barcode, a.type === "pickup", w, where);
    applyExtras(a, out, w, where);

    // "station" / "stationarea" written straight in the action (old form) is not a target
    ["station", "stationarea", "stationorarea"].forEach((k) => {
      if ((a.extras || []).some((x) => x.key === k)) {
        w.push(where + ': "' + k + '" is written directly in the action. The manual puts it inside "target" (10.8); turn on Target and move it there.');
      }
    });
    if (a.events.some((e) => e.name === "max_retries") && !a.maxRetries.on) {
      w.push(where + ": the max_retries event only fires when max_retries is set on the action.");
    }
    if (targetOn && a.target.mode === "barcode" && !a.barcode.on) {
      w.push(where + ": target @BARCODE needs the Barcode option on this action, so the codes read earlier are processed.");
    }
    if (targetOn && a.target.mode === "expression" && /@REQUEST|@RESPONSE/.test(a.target.expr || "") && !a.request.on) {
      w.push(where + ": the target uses the request response, but this action has no request.");
    }
    return out;
  }

  /* ---------- order + workflow ---------- */

  function checkVariables(vars, w) {
    const seen = {};
    vars.forEach((v, i) => {
      const name = cleanVarName(v.name);
      const where = "Variable " + (i + 1);
      if (!name) w.push(where + ": the name is empty.");
      if (S.RESERVED_VAR_NAMES.includes(name.toUpperCase())) w.push(where + ": @" + name + " is a reserved special variable.");
      if (name && seen[name]) w.push(where + ": @" + name + " is defined twice.");
      seen[name] = true;
      if (/;/.test(v.desc || "")) w.push(where + ": the description must not contain ';'.");
      if (!String(v.desc || "").trim()) w.push(where + ": add a description, it is shown on the HMI.");
    });
  }

  function buildOrder(state, ctx, w) {
    const o = state.order;
    const out = {};
    if (o.priority.on) out.priority = numOrVar(o.priority.value, w, "Order › priority");
    if (o.repeat.on) out.repeat = numOrVar(o.repeat.value, w, "Order › repeat");
    if (o.concurrency && o.concurrency.on) out.concurrency = numOrVar(o.concurrency.value, w, "Order › concurrency");
    if (o.unique && o.unique.on) out.unique = true;
    const r = o.recipient;
    if (r.mode === "self") out.recipient = { serialnumber: "@SERIALNUMBER" };
    if (r.mode === "list") {
      const rec = {};
      const serials = list(r.serials).map(num);
      const cols = list(r.collectives);
      if (serials.length) rec.serialnumber = one(serials);
      if (cols.length) rec.collective = one(cols);
      if (!serials.length && !cols.length) w.push("Order: the recipient needs serial numbers or collectives.");
      out.recipient = rec;
    }
    if (out.recipient && r.indexed) out.recipient = { 0: out.recipient };
    if (o.start.on) out.start = buildCondition(o.start.cond, w, "Order › start");
    if (o.create.on) out.create = buildCondition(o.create.cond, w, "Order › create");
    if (o.events.length) out.event = buildEvents(o.events, "order", null, ctx, w, "Order");
    applyExtras(o, out, w, "Order");

    const step = state.output && state.output.stepTen ? 10 : 1;
    const actions = {};
    state.actions.forEach((a, i) => (actions[String(i * step)] = buildAction(a, i, ctx, w)));
    if (!state.actions.length) w.push("Order: add at least one action.");
    out.action = actions;
    return out;
  }

  function isValidWorkflowId(id) {
    return /^\d+$/.test(id) || R.all("SPECIAL_WORKFLOW_IDS").some((x) => x.value === id);
  }

  function build(state) {
    workflowBodyKey = state.output && state.output.postKey ? "post" : "data";
    const warnings = [];
    const ctx = { vars: state.variables || [], actions: state.actions || [] };
    const id = String(state.meta.id).trim();
    if (!isValidWorkflowId(id)) warnings.push("Workflow: the id must be an integer (e.g. 17).");
    if (!String(state.meta.name || "").trim()) warnings.push("Workflow: give the workflow a name.");
    checkVariables(ctx.vars, warnings);

    const wf = { name: String(state.meta.name || "").trim(), status: Number(state.meta.status) === 99 ? 99 : 0 };
    applyExtras(state.meta, wf, warnings, "Workflow");
    wf.order = buildOrder(state, ctx, warnings);

    // A transport workflow normally drops every load it picks up. Actions behind a skip
    // condition are fallbacks (e.g. drop to an exception area) and are not counted.
    const always = (a) => !a.skip.on && !a.skip2.on;
    // a barcode camera calibration picks up without dropping (manual 10.11.4)
    const calibration = (a) => (a.barcode.extras || []).some((x) => x.key === "focus_calibration" && x.bool);
    const picks = ctx.actions.filter((a) => a.type === "pickup" && always(a) && !calibration(a)).length;
    const drops = ctx.actions.filter((a) => a.type === "drop" && always(a)).length;
    if (picks > drops) {
      warnings.push(
        "Pickup / drop: " + picks + (picks === 1 ? " pickup" : " pickups") + " but " + drops + (drops === 1 ? " drop" : " drops") +
          ". Each pickup usually needs a drop, otherwise the vehicle ends the order loaded."
      );
    }

    const usedAsTarget = new Set(ctx.actions.filter((a) => a.target && a.target.mode === "variable").map((a) => a.target.varUid));
    const usedInText = new Set(scanVariables(state).filter((u) => !u.special).map((u) => u.name));
    ctx.vars.forEach((v) => {
      if (!usedAsTarget.has(v.uid) && !usedInText.has(cleanVarName(v.name))) {
        warnings.push("Variable @" + cleanVarName(v.name) + " is not used. Pick it as a target, or write it in a field: " + varDeclaration(v));
      }
    });

    return { id: id || "0", workflow: wf, warnings };
  }

  function toText(state) {
    const res = build(state);
    let text = JSON.stringify({ [res.id]: res.workflow }, null, 2);
    if (state.output && state.output.mode === "fragment") {
      text = text.split("\n").slice(1, -1).map((l) => l.replace(/^ {2}/, "")).join("\n");
    }
    return { text, warnings: res.warnings };
  }

  const api = { build, toText, varDeclaration, cleanVarName, scanVariables, scanMappings, buildCondition, buildRequest, buildTypedValue };
  WF.generator = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
