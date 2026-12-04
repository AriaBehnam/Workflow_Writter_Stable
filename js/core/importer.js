/* Reads a workflow written by hand (JSON) back into the editor state, so it can be
   edited with the form. The reverse of generator.js.
   Anything that is not recognised is kept as a JSON attribute, so nothing is lost.
   Pure functions: no DOM access, so it can be tested with Node. */
(function (root) {
  "use strict";
  const WF = (root.WF = root.WF || {});
  const req = (p) => (typeof require === "function" ? require(p) : null);
  const R = WF.registry || req("./registry.js");
  const J = WF.json || req("./json.js");
  const S = WF.schema || req("./schema.js");
  const M = WF.model || req("./model.js");
  const G = () => WF.generator || req("./generator.js");

  const isPlain = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
  const isNum = (v) => typeof v === "number" || J.isNumeric(v);
  // a number, or a variable such as "@PRIORITY" / "@REPEAT;Repeats;list;1,2,5"
  const isNumOrVar = (v) => isNum(v) || (typeof v === "string" && v.trim().startsWith("@"));
  const numOrVar = (v) => (isNum(v) ? Number(v) : String(v).trim());
  const pretty = (v) => JSON.stringify(v, null, 2);

  /* ---------- small readers ---------- */

  /** "A1" | ["A1", "A2"] | {"0": "A1"} -> ["A1", "A2"]; null when not a list of texts. */
  function asList(v) {
    if (typeof v === "string" || typeof v === "number") return [String(v)];
    if (Array.isArray(v) && v.every((x) => typeof x === "string" || typeof x === "number")) return v.map(String);
    if (isPlain(v) && Object.values(v).every((x) => typeof x === "string")) return Object.values(v);
    return null;
  }

  /** ">=50" | "40 - 60" | "!0" | 500 -> { op, value, value2 } */
  function parseOp(v) {
    if (typeof v === "number") return { op: "", value: String(v), value2: "" };
    if (typeof v !== "string") return null;
    const s = v.trim();
    let m = s.match(/^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/);
    if (m) return { op: "range", value: m[1], value2: m[2] };
    m = s.match(/^(<=|>=|<|>|!|=)?\s*(-?\d+(?:\.\d+)?)$/);
    if (m) return { op: m[1] === "=" || !m[1] ? "" : m[1], value: m[2], value2: "" };
    return null;
  }

  /** "@NAME;Description;type[;extra]" -> declaration, or null. */
  function parseDeclaration(s) {
    const m = typeof s === "string" && s.match(/^@([A-Za-z_][A-Za-z0-9_]*);([^;]*);([A-Za-z_]+)(?:;(.*))?$/);
    return m ? { name: m[1], desc: m[2], type: m[3], extra: m[4] || "" } : null;
  }

  function timespanText(spans) {
    return spans.map((s) => (Array.isArray(s) ? s[0] + "-" + s[1] : s.start + "-" + s.end)).join(", ");
  }

  /* ---------- typed values (reverse of buildTypedValue) ---------- */

  /** Fill a typed item of the given definition from a JSON value; null when it does not fit. */
  function typedFrom(def, value, ctx) {
    const it = M.newTypedItem(def);
    switch (def.type) {
      case "bool":
        if (typeof value !== "boolean") return null;
        it.bool = value;
        return it;
      case "number":
        if (!isNum(value)) return null;
        it.value = String(value);
        return it;
      case "string":
      case "enum":
        if (typeof value !== "string") return null;
        it.value = value;
        return it;
      case "opnumber": {
        const p = parseOp(value);
        if (!p) return null;
        return Object.assign(it, p);
      }
      case "list":
      case "listOne":
      case "semaphore": {
        const l = asList(value);
        if (!l) return null;
        it.names = l.join(", ");
        return it;
      }
      case "numListOne": {
        const l = asList(value);
        if (!l || !l.every(isNum)) return null;
        it.names = l.join(", ");
        return it;
      }
      case "stationTarget": {
        const keys = isPlain(value) ? Object.keys(value) : [];
        if (keys.length !== 1 || !["station", "stationarea", "stationorarea"].includes(keys[0])) return null;
        const l = asList(value[keys[0]]);
        if (!l) return null;
        it.tkey = keys[0];
        it.names = l.join(", ");
        return it;
      }
      case "indexedNumbers": {
        if (!isPlain(value) || !Object.values(value).every(isNum)) return null;
        it.names = Object.keys(value).sort((a, b) => a - b).map((k) => value[k]).join(", ");
        return it;
      }
      case "json":
        it.json = pretty(value);
        return it;
      case "condition": {
        const c = parseCondition(value, ctx, "");
        if (!c) return null;
        it.cond = c;
        return it;
      }
      case "request": {
        const r = parseRequest(value, ctx, "");
        if (!r) return null;
        it.req = r;
        return it;
      }
      case "fields":
        return fieldsFrom(it, value, ctx);
      case "boolMap":
        if (!isPlain(value) || !Object.values(value).every((x) => typeof x === "boolean")) return null;
        it.rows = Object.keys(value).map((k) => M.newIoEntry(k, value[k]));
        return it;
      case "pairs":
        if (!isPlain(value) || !Object.values(value).every((x) => typeof x === "string")) return null;
        it.pairs = Object.keys(value).map((k) => M.newPair(k, value[k]));
        return it;
      case "coordinates":
        if (!Array.isArray(value) || !value.every((c) => isPlain(c) && isNum(c.x) && isNum(c.y))) return null;
        it.rows = value.map((c) => ({ uid: M.uid(), x: String(c.x), y: String(c.y), angle: c.angle == null ? "" : String(c.angle) }));
        return it;
      case "time":
        if (!isPlain(value) || !Array.isArray(value.timespan)) return null;
        it.spans = timespanText(value.timespan);
        it.days = Array.isArray(value.dayofweek) ? value.dayofweek.map(Number) : [];
        return it;
      case "schedule":
        if (!isPlain(value) || !Object.values(value).every(Array.isArray)) return null;
        it.sched = {};
        for (let d = 1; d <= 7; d++) it.sched[String(d)] = value[d] ? timespanText(value[d]) : "";
        return it;
      case "ioOutput":
        return ioFrom(it, value) || null;
      case "active":
        if (isPlain(value) && "agiloxio" in value && Object.keys(value).length === 1) {
          it.activeMode = "io";
          return ioFrom(it, value.agiloxio) || null;
        }
        if (isPlain(value) && isPlain(value.request) && Object.keys(value).length === 1) {
          const r = parseRequest(value.request, ctx, "");
          if (!r) return null;
          it.activeMode = "request";
          it.req = r;
          return it;
        }
        return null;
      case "expression": {
        if (!Array.isArray(value)) return null;
        const obj = {};
        for (const e of value) {
          if (!isPlain(e) || !("type" in e)) return null;
          obj[e.type] = e.value;
        }
        const c = parseCondition(obj, ctx, "");
        if (!c) return null;
        it.cond = c;
        return it;
      }
      case "permitted":
        if (!isPlain(value) || !Object.values(value).every(Array.isArray)) return null;
        it.rows = Object.keys(value).map((k) => ({ uid: M.uid(), family: k, types: value[k].join(", ") }));
        return it;
      case "surrogate":
        if (typeof value === "boolean") it.smode = String(value);
        else if (typeof value === "string") Object.assign(it, { smode: "text", value });
        else if (isPlain(value) && Object.keys(value).join() === "station" && asList(value.station)) Object.assign(it, { smode: "station", names: asList(value.station).join(", ") });
        else return null;
        return it;
      default:
        return null;
    }
  }

  function getPath(obj, path) {
    return path.split(".").reduce((o, k) => (isPlain(o) && k in o ? o[k] : undefined), obj);
  }

  function fieldsFrom(it, value, ctx) {
    if ("emptyValue" in it && value === it.emptyValue) {
      it.f.forEach((sub) => sub.optional && clearSub(sub));
      return it;
    }
    if (!isPlain(value)) return null;
    // every key in the value must be covered by a sub-field, otherwise nothing would be lost silently
    const covered = new Set(it.f.map((sub) => sub.key.split(".")[0]));
    if (Object.keys(value).some((k) => !covered.has(k))) return null;
    for (const sub of it.f) {
      const v = getPath(value, sub.key);
      if (v === undefined) {
        if (!sub.optional) return null;
        clearSub(sub);
        continue;
      }
      const parsed = typedFrom({ type: sub.type, options: sub.options }, v, ctx);
      if (!parsed) return null;
      ["op", "value", "value2", "bool", "names", "json", "tkey"].forEach((k) => k in parsed && (sub[k] = parsed[k]));
    }
    return it;
  }

  function clearSub(sub) {
    sub.value = "";
    sub.names = "";
    sub.bool = false;
  }

  /** { "conveyor1": { "output": {"8": 1} } } or { … "command": {"x": true} } */
  function ioFrom(it, value) {
    if (typeof value === "string") {
      it.ioMode = "text";
      it.io = value;
      return it;
    }
    if (!isPlain(value) || Object.keys(value).length !== 1) return null;
    const io = Object.keys(value)[0];
    const body = value[io];
    if (typeof body === "string") {
      // { "IO name": "@MAPPING;…" }: the mapping gives the commands
      it.ioMode = "text";
      it.ioName = io;
      it.io = body;
      return it;
    }
    if (!isPlain(body) || Object.keys(body).length !== 1) return null;
    const mode = Object.keys(body)[0];
    if (mode !== "output" && mode !== "command") return null;
    it.io = io;
    it.ioMode = mode;
    it.ioRows = Object.keys(body[mode]).map((k) => M.newIoEntry(k, mode === "output" ? true : !!body[mode][k]));
    return it;
  }

  /* ---------- attributes ---------- */

  /** An extra attribute; typed when the registry knows it, otherwise kept as JSON. */
  function attribute(listName, key, value, ctx, where) {
    const def = R.find(listName, key);
    const typed = def && typedFrom(def, value, ctx);
    if (typed) {
      typed.key = key;
      return typed;
    }
    const raw = M.newAttribute({ value: key, type: "json" });
    raw.json = pretty(value);
    ctx.kept.push(where + " › " + key);
    return raw;
  }

  function restAsAttributes(listName, rest, holder, ctx, where) {
    Object.keys(rest).forEach((k) => holder.extras.push(attribute(listName, k, rest[k], ctx, where)));
  }

  /* ---------- request ---------- */

  function parseRequest(r, ctx, where) {
    if (!isPlain(r)) return null;
    const rq = M.newRequest();
    rq.method = ""; // not written unless the original has it
    const rest = Object.assign({}, r);
    const take = (k) => {
      const v = rest[k];
      delete rest[k];
      return v;
    };
    if (typeof rest.uri === "string") rq.uri = take("uri");
    // a known fixed address (e.g. the self request) comes back with its switch on
    if (R.all("REQUEST_PRESETS").some((p) => p.value === rq.uri)) rq.preset = rq.uri;
    if (rest.method === "get" || rest.method === "post") rq.method = take("method");
    if (isPlain(rest.headers) && Object.values(rest.headers).every((x) => typeof x === "string")) {
      const hd = take("headers");
      rq.headers = Object.keys(hd).map((k) => M.newPair(k, hd[k]));
    }
    if (isNum(rest.timeout)) rq.timeout = { on: true, value: Number(take("timeout")) };
    if (isNum(rest.interval)) rq.interval = { on: true, value: Number(take("interval")) };
    if (typeof rest.json === "boolean") rq.json = take("json");
    else rq.json = false;
    // "data", or "post" in older AGILOX versions
    const bodyKey = "data" in rest ? "data" : "post" in rest ? "post" : null;
    if (bodyKey) {
      ctx.requests.push({ rq, key: bodyKey });
      const body = take(bodyKey);
      if (isPlain(body) && Object.values(body).every((x) => typeof x === "string")) {
        rq.dataMode = "kv";
        rq.data = Object.keys(body).map((k) => M.newPair(k, body[k]));
      } else {
        rq.dataMode = "raw";
        rq.raw = isPlain(body) ? J.beautify(JSON.stringify(body), true).text : pretty(body);
      }
    }
    if ("surrogate" in rest) {
      const sur = typedFrom({ type: "surrogate" }, rest.surrogate, ctx);
      if (sur) {
        delete rest.surrogate;
        rq.surrogate = { on: true, type: "surrogate", smode: sur.smode, value: sur.value, names: sur.names };
      }
    }
    if ("regex_replace" in rest || Object.keys(rest).length) restAsAttributes("ATTR.request", rest, rq, ctx, where + " request");
    return rq;
  }

  /* ---------- conditions ---------- */

  function conditionItem(kindKey, value, ctx, where) {
    const neg = kindKey.startsWith("!");
    const kind = neg ? kindKey.slice(1) : kindKey;
    const def = R.find("CONDITION_KINDS", kind);
    let it = null;
    if (def) {
      if (def.type === "toggles") {
        it = M.newConditionItem(kind);
        if (isPlain(value) && !Array.isArray(value)) {
          it.or = value.operator === "or";
          it.names = Object.keys(value).filter((k) => k !== "operator").map((k) => value[k]).join(", ");
        } else {
          const l = asList(value);
          if (!l) it = null;
          else it.names = l.join(", ");
        }
      } else if (def.type === "io") {
        it = ioConditionItem(kind, value);
      } else {
        const typed = typedFrom(def, value, ctx);
        if (typed) it = Object.assign(M.newConditionItem(kind), typed, { kind });
      }
    }
    if (!it) {
      // unknown rule: keep its JSON
      it = Object.assign(M.newConditionItem(kind), { type: "json", json: pretty(value) });
      ctx.kept.push(where + " › " + kindKey);
    }
    it.neg = neg;
    return it;
  }

  function ioConditionItem(kind, value) {
    if (typeof value === "string") {
      const t = M.newConditionItem(kind);
      return Object.assign(t, { ioMode: "text", io: "", ioText: value });
    }
    if (!isPlain(value) || Object.keys(value).length !== 1) return null;
    const io = Object.keys(value)[0];
    const body = value[io];
    if (typeof body === "string") {
      const t = M.newConditionItem(kind);
      return Object.assign(t, { ioMode: "text", io, ioText: body });
    }
    if (!isPlain(body) || Object.keys(body).length !== 1) return null;
    const mode = Object.keys(body)[0];
    if (mode !== "input" && mode !== "state") return null;
    const it = M.newConditionItem(kind);
    it.io = io;
    it.ioMode = mode;
    const entries = Object.assign({}, body[mode]);
    it.ioOr = entries.operator === "or";
    delete entries.operator;
    it.ioEntries = Object.keys(entries).map((k) => M.newIoEntry(k, mode === "input" ? Number(entries[k]) === 1 : !!entries[k]));
    if (!it.ioEntries.length) it.ioEntries = [M.newIoEntry("0", true)];
    return it;
  }

  function parseCondition(obj, ctx, where) {
    if (!isPlain(obj)) return null;
    // { "condition": { … } }: the same rules, wrapped (kept that way when written back)
    const keys = Object.keys(obj);
    if (keys.length === 1 && keys[0] === "condition" && isPlain(obj.condition)) {
      const inner = parseCondition(obj.condition, ctx, where);
      inner.wrap = true;
      return inner;
    }
    const cond = M.newCondition();
    if (obj.operator === "or") cond.operator = "or";
    Object.keys(obj).forEach((k) => {
      if (k === "operator") return;
      cond.items.push(conditionItem(k, obj[k], ctx, where));
    });
    return cond;
  }

  /* ---------- events ---------- */

  function parseEvent(name, value, ctx, where) {
    const ev = M.newEvent(name);
    if (typeof value === "string") {
      const m = value.match(/^action_goto(\d+)$/);
      ev.kind = "method";
      if (m) {
        ev.method = "action_goto";
        ctx.gotos.push({ ev, index: Number(m[1]) });
      } else ev.method = value;
      return ev;
    }
    if (isPlain(value) && Object.keys(value).length === 1) {
      const key = Object.keys(value)[0];
      const v = value[key];
      if (key === "notification" && typeof v === "string") return Object.assign(ev, { kind: "notification", text: v });
      if ((key === "toggle_on" || key === "toggle_off") && typeof v === "string") return Object.assign(ev, { kind: "toggle", toggleOn: key === "toggle_on", toggleName: v });
      if (key === "workflow" && isPlain(v) && Object.keys(v).every((k) => k === "id" || k === "variables")) {
        ev.kind = "workflow";
        ev.wfId = v.id == null ? "" : String(v.id);
        ev.wfVars = isPlain(v.variables) ? Object.keys(v.variables).map((k) => M.newPair(k, String(v.variables[k]))) : [];
        return ev;
      }
      if (key === "request") {
        const r = parseRequest(v, ctx, where);
        if (r) return Object.assign(ev, { kind: "request", request: r });
      }
      const def = R.all("HANDLER_KINDS").find((d) => d.wrap === key && d.type);
      const typed = def && typedFrom(def, v, ctx);
      if (typed) {
        delete typed.uid;
        return Object.assign(ev, typed, { kind: def.value, wrap: def.wrap });
      }
    }
    // several reactions in one object, e.g. { "workflow": …, "request": … }
    if (isPlain(value) && Object.keys(value).length > 1) {
      const keptBefore = ctx.kept.length;
      const parts = Object.keys(value).map((k) => parseEvent(name, { [k]: value[k] }, ctx, where));
      if (parts.every((x) => x.kind !== "custom" && x.kind !== "method")) {
        const first = parts[0];
        first.more = parts.slice(1);
        return first;
      }
      ctx.kept.length = keptBefore;
    }
    // anything else: the whole reaction as JSON
    ctx.kept.push(where);
    return Object.assign(ev, { kind: "custom", type: "json", wrap: "", json: pretty(value) });
  }

  function parseEvents(obj, ctx, where) {
    if (!isPlain(obj)) return null;
    return Object.keys(obj).map((name) => parseEvent(name, obj[name], ctx, where + " › event " + name));
  }

  /* ---------- targets ---------- */

  function variableFor(decl, ctx) {
    let v = ctx.vars.find((x) => x.name === decl.name);
    if (!v) {
      v = M.newVariable(decl.name, decl.desc, decl.type);
      v.extra = decl.extra;
      ctx.vars.push(v);
    }
    return v;
  }

  function parseTarget(a, t, ctx, where) {
    const target = a.target;
    if (typeof t === "string") {
      target.mode = "expression";
      target.expr = t;
      return;
    }
    if (!isPlain(t)) {
      target.mode = "none";
      target.extras.push(attribute("ATTR.target", "target", t, ctx, where));
      return;
    }
    const rest = Object.assign({}, t);
    const single = (key) => {
      const l = asList(rest[key]);
      return l && l.length === 1 ? l[0] : null;
    };
    const keys = ["station", "stationarea", "stationorarea"].filter((k) => k in rest);
    if (keys.length === 1 && asList(rest[keys[0]])) {
      const key = keys[0];
      const one = single(key);
      const decl = parseDeclaration(one);
      if (key === "station" && one === "@BARCODE") target.mode = "barcode";
      else if (decl) {
        target.mode = "variable";
        target.varUid = variableFor(decl, ctx).uid;
        // keep the key when it is not the one the variable type implies
        const t = R.find("VAR_TYPES", decl.type);
        if (!t || t.targetKey !== key) target.varKey = key;
      } else if (key === "station") {
        target.mode = "stations";
        target.stations = asList(rest.station).join(", ");
      } else if (key === "stationarea") {
        target.mode = "areas";
        target.areas = asList(rest.stationarea).join(", ");
      } else {
        target.mode = "stationorarea";
        target.mixed = asList(rest.stationorarea).join(", ");
        if (rest.sort === "sequential") {
          target.sequential = true;
          delete rest.sort;
        }
      }
      delete rest[key];
    } else {
      target.mode = "none";
    }
    restAsAttributes("ATTR.target", rest, target, ctx, where + " › target");
  }

  /* ---------- actions ---------- */

  function parseAction(obj, ctx, where) {
    if (!isPlain(obj)) {
      const a = M.newAction("drive");
      a.extras.push(attribute("ATTR.action", "action", obj, ctx, where));
      return a;
    }
    const type = typeof obj.action === "string" ? obj.action : "drive";
    const a = M.newAction(type);
    const def = R.find("ACTION_TYPES", type);
    a.needsTarget = def ? !!def.needsTarget : "target" in obj;
    const rest = Object.assign({}, obj);
    delete rest.action;
    const take = (k) => {
      const v = rest[k];
      delete rest[k];
      return v;
    };
    if (typeof rest.comment === "string") a.comment = take("comment");
    if (type === "wait" && isNumOrVar(rest.time)) a.time = String(numOrVar(take("time")));
    // a target is written only when the original has one (also on wait / charge …)
    a.targetOn = "target" in rest;
    if (a.targetOn) parseTarget(a, take("target"), ctx, where);
    if (asList(rest.ignore_barrier)) a.ignoreBarrier = { on: true, value: asList(take("ignore_barrier")).join(", ") };
    if (isPlain(rest.request)) {
      const r = parseRequest(rest.request, ctx, where + " ›");
      if (r) {
        a.request = { on: true, req: r };
        delete rest.request;
      }
    }
    [["action_skip", "skip"], ["action_skip2", "skip2"]].forEach(([key, prop]) => {
      const c = key in rest && parseCondition(rest[key], ctx, where + " › " + key);
      if (c) {
        a[prop] = { on: true, cond: c };
        delete rest[key];
      }
    });
    [["max_speed", "maxSpeed"], ["retry", "retry"], ["max_retries", "maxRetries"]].forEach(([key, prop]) => {
      if (isNumOrVar(rest[key])) a[prop] = { on: true, value: numOrVar(take(key)) };
    });
    if ("event" in rest) {
      const evs = parseEvents(rest.event, ctx, where);
      if (evs) {
        a.events = evs;
        delete rest.event;
      }
    }
    if ("barcode" in rest) parseBarcode(a, take("barcode"), ctx, where);
    restAsAttributes("ATTR.action", rest, a, ctx, where);
    return a;
  }

  function parseBarcode(a, bc, ctx, where) {
    a.barcode.on = true;
    if (bc === true) return;
    if (!isPlain(bc)) {
      a.barcode.extras.push(attribute("ATTR.barcode", "barcode", bc, ctx, where));
      return;
    }
    const rest = Object.assign({}, bc);
    const types = a.type === "pickup" ? S.BARCODE_READ_TYPES : S.BARCODE_PROCESS_TYPES;
    if (typeof rest.light === "boolean") {
      a.barcode.light = rest.light;
      delete rest.light;
    }
    if (typeof rest.type === "string" && types.includes(rest.type)) {
      a.barcode.type = rest.type;
      delete rest.type;
    }
    const c = rest.crop;
    if (isPlain(c) && ["width", "height", "left", "top"].every((k) => isNum(c[k])) && Object.keys(c).length === 4) {
      a.barcode.crop = { on: true, width: String(c.width), height: String(c.height), left: String(c.left), top: String(c.top) };
      delete rest.crop;
    }
    restAsAttributes("ATTR.barcode", rest, a.barcode, ctx, where + " › barcode");
  }

  /* ---------- order + workflow ---------- */

  function parseRecipient(o, r) {
    if (isPlain(r) && Object.keys(r).join() === "0" && isPlain(r["0"])) {
      if (!parseRecipient(o, r["0"])) return false;
      o.recipient.indexed = true;
      return true;
    }
    if (!isPlain(r) || !Object.keys(r).every((k) => k === "serialnumber" || k === "collective")) return false;
    if (r.serialnumber === "@SERIALNUMBER" && !r.collective) {
      o.recipient.mode = "self";
      return true;
    }
    const serials = r.serialnumber == null ? [] : asList(r.serialnumber);
    const cols = r.collective == null ? [] : asList(r.collective);
    if (!serials || !cols) return false;
    o.recipient = { mode: "list", serials: serials.join(", "), collectives: cols.join(", ") };
    return true;
  }

  function parseOrder(state, order, ctx) {
    const o = state.order;
    if (!isPlain(order)) return;
    const rest = Object.assign({}, order);
    const take = (k) => {
      const v = rest[k];
      delete rest[k];
      return v;
    };
    [["priority", "priority"], ["repeat", "repeat"], ["concurrency", "concurrency"]].forEach(([key, prop]) => {
      if (isNumOrVar(rest[key])) o[prop] = { on: true, value: numOrVar(take(key)) };
    });
    if (typeof rest.unique === "boolean") o.unique = { on: take("unique") };
    if ("recipient" in rest && parseRecipient(o, rest.recipient)) delete rest.recipient;
    ["start", "create"].forEach((key) => {
      const c = key in rest && parseCondition(rest[key], ctx, "Order › " + key);
      if (c) {
        o[key] = { on: true, cond: c };
        delete rest[key];
      }
    });
    if ("event" in rest) {
      const evs = parseEvents(rest.event, ctx, "Order");
      if (evs) {
        o.events = evs;
        delete rest.event;
      }
    }
    if (isPlain(rest.action)) {
      const actions = take("action");
      const keys = Object.keys(actions).sort((x, y) => (J.isNumeric(x) && J.isNumeric(y) ? Number(x) - Number(y) : 0));
      state.actions = keys.map((k, i) => parseAction(actions[k], ctx, "Action " + i));
      ctx.actionKeys = keys;
      const tens = keys.every((k, i) => String(i * 10) === k);
      const plain = keys.every((k, i) => String(i) === k);
      if (tens && keys.length > 1) state.output.stepTen = true;
      else if (!plain) ctx.notes.push("Action numbers " + keys.join(", ") + " are renumbered 0–" + (keys.length - 1) + ". action_goto still points to the same actions (it counts positions).");
    }
    restAsAttributes("ATTR.order", rest, o, ctx, "Order");
  }

  function parseWorkflow(id, wf) {
    const ctx = { vars: [], gotos: [], kept: [], notes: [], warnings: [], requests: [], actionKeys: [] };
    const state = M.newState();
    state.meta.id = String(id);
    const rest = Object.assign({}, wf);
    if (typeof rest.name === "string") {
      state.meta.name = rest.name;
      delete rest.name;
    }
    if ("status" in rest && isNum(rest.status)) {
      state.meta.status = Number(rest.status) === 99 ? 99 : 0;
      delete rest.status;
    } else if (!("status" in rest)) {
      ctx.warnings.push('The workflow has no "status" (required, manual 10.3). It is written as 0 (enabled).');
    }
    if ("order" in rest) {
      parseOrder(state, rest.order, ctx);
      delete rest.order;
    }
    restAsAttributes("ATTR.workflow", rest, state.meta, ctx, "Workflow");
    state.variables = ctx.vars;
    // action_gotoN counts positions, so it can be resolved once all actions exist
    const keys = ctx.actionKeys;
    ctx.gotos.forEach(({ ev, index }) => {
      if (state.actions[index]) ev.gotoUid = state.actions[index].uid;
      else ctx.warnings.push("action_goto" + index + " points to an action that does not exist (there are " + state.actions.length + " actions; goto counts positions from 0).");
      // goto counts positions; a different action with the key N is a likely mix-up
      const pos = keys.indexOf(String(index));
      if (state.actions[index] && pos >= 0 && pos !== index) {
        ctx.warnings.push(
          "action_goto" + index + " jumps to the action with key \"" + keys[index] + "\" (position " + index + "), not to the action with key \"" + index +
            "\". goto counts positions; if you meant key \"" + index + "\", write action_goto" + pos + "."
        );
      }
    });
    // body key: the workflow switch follows the majority; the other requests keep their own
    const posts = ctx.requests.filter((r) => r.key === "post").length;
    const datas = ctx.requests.length - posts;
    const usePost = posts > 0 && posts >= datas;
    state.output.postKey = usePost;
    ctx.requests.forEach((r) => {
      if ((r.key === "post") !== usePost) r.rq.bodyKey = r.key;
    });
    if (usePost) ctx.notes.unshift('Request bodies use "post" (older AGILOX versions): the "post" body switch is turned on.');
    if (posts && datas) ctx.notes.push('Requests use both "data" and "post"; each request keeps its own.');
    const n = state.actions.length;
    ctx.notes.unshift(
      "Read workflow " + state.meta.id + " “" + state.meta.name + "”: " + n + (n === 1 ? " action" : " actions") +
        (state.order.events.length ? ", " + state.order.events.length + " order event(s)" : "") +
        (ctx.vars.length ? ", HMI variable(s) " + ctx.vars.map((v) => "@" + v.name).join(", ") : "") + "."
    );
    if (ctx.kept.length) ctx.notes.push("Kept as JSON (not recognised, still written as is): " + ctx.kept.join("; ") + ".");
    return { state, notes: ctx.notes.concat(ctx.warnings.map((x) => "Check: " + x)), warnings: ctx.warnings };
  }

  const looksLikeWorkflow = (v) => isPlain(v) && (isPlain(v.order) || ("name" in v && "status" in v));

  /** Find workflows in pasted text. Returns { ok, error?, workflows: [{ id, name, value }] }. */
  function findWorkflows(text) {
    const res = J.parseLooseJson(text);
    if (!res.ok) return { ok: false, error: "This is not valid JSON: " + res.error, workflows: [] };
    const v = res.value;
    if (looksLikeWorkflow(v)) return { ok: true, workflows: [{ id: "100", name: v.name || "", value: v, noId: true }] };
    if (isPlain(v)) {
      const list = Object.keys(v)
        .filter((k) => looksLikeWorkflow(v[k]))
        .map((k) => ({ id: k, name: v[k].name || "", value: v[k] }));
      if (list.length) return { ok: true, workflows: list };
    }
    return { ok: false, error: 'No workflow found. Paste { "17": { "name": …, "order": { … } } } or "17": { … }.', workflows: [] };
  }

  /** Text -> editor state of one workflow (by id when the text holds several). */
  function importText(text, id) {
    const found = findWorkflows(text);
    if (!found.ok) return found;
    const pick = id == null ? found.workflows[0] : found.workflows.find((w) => w.id === String(id));
    if (!pick) return { ok: false, error: "Workflow " + id + " is not in the text.", workflows: found.workflows };
    const res = parseWorkflow(pick.id, pick.value);
    if (pick.noId) res.notes.unshift("The text has no workflow id; it is set to " + pick.id + ".");
    return Object.assign({ ok: true, workflows: found.workflows }, res);
  }

  /** Parts of an editor state kept as raw JSON (custom reactions, unknown rules / attributes). */
  function countKept(v) {
    if (Array.isArray(v)) return v.reduce((n, x) => n + countKept(x), 0);
    if (!isPlain(v)) return 0;
    let n = (v.type === "json" && typeof v.json === "string") || v.kind === "custom" ? 1 : 0;
    Object.keys(v).forEach((k) => (n += countKept(v[k])));
    return n;
  }

  /** A workflow saved with an older version may hold parts as JSON that are recognised now
      (e.g. AGILOX IO given as text). Writes it and reads it again; returns { state, fixed }
      when that recognises more, else null. Editor-only data (ids, folder, output, variable
      descriptions of unused variables) is kept. */
  function refresh(state) {
    const before = countKept(state);
    if (!before) return null;
    let res;
    try {
      const built = G().build(state);
      res = parseWorkflow(built.id, built.workflow);
    } catch (e) {
      return null;
    }
    const after = countKept(res.state);
    if (after >= before) return null;
    const st = res.state;
    st.docUid = state.docUid;
    st.docFolder = state.docFolder;
    st.output = Object.assign({}, state.output);
    const have = new Set(st.variables.map((v) => G().cleanVarName(v.name)));
    (state.variables || []).forEach((v) => {
      if (!have.has(G().cleanVarName(v.name))) st.variables.push(v);
    });
    return { state: st, fixed: before - after };
  }

  /* ---------- checking a whole collection ---------- */

  function eventsOf(state) {
    const all = state.order.events.map((e) => ({ ev: e, where: "Order" }));
    state.actions.forEach((a, i) => a.events.forEach((e) => all.push({ ev: e, where: "Action " + i })));
    const out = [];
    all.forEach(({ ev, where }) => [ev].concat(ev.more || []).forEach((r) => out.push({ r, name: ev.name, where })));
    return out;
  }

  /** Check every workflow of a pasted collection, and the links between them.
      Returns [{ id, name, errors: [...], infos: [...] }]. */
  function checkCollection(text) {
    const found = findWorkflows(text);
    if (!found.ok) return { ok: false, error: found.error, results: [] };
    const parsed = found.workflows.map((w) => {
      const res = importText(text, w.id);
      return { id: w.id, name: w.name, res, built: G().build(res.state) };
    });
    const byId = new Map(parsed.map((p) => [p.id, p]));
    const names = {};
    parsed.forEach((p) => (names[p.name] = (names[p.name] || []).concat(p.id)));
    const results = parsed.map((p) => {
      const errors = p.built.warnings.concat(p.res.warnings || []);
      const infos = p.res.notes.filter((n) => /Kept as JSON|both "data" and "post"/.test(n));
      eventsOf(p.res.state).forEach(({ r, name, where }) => {
        if (r.kind !== "workflow") return;
        const target = byId.get(String(r.wfId).trim());
        const at = where + " › event " + name + ": starts workflow " + r.wfId;
        if (!target) return errors.push(at + ", which is not in this collection.");
        const passed = (r.wfVars || []).map((x) => String(x.k).trim().replace(/^@?/, ""));
        const uses = new Set(G().scanVariables(target.res.state).map((u) => u.name.split(".")[0]));
        target.res.state.variables.forEach((v) => uses.add(v.name));
        passed.forEach((v) => {
          if (!uses.has(v) && !S.RESERVED_VAR_NAMES.includes(v.toUpperCase())) errors.push(at + " and passes @" + v + ", which that workflow does not use.");
        });
        const missing = [...uses].filter((u) => !passed.includes(u) && !S.RESERVED_VAR_NAMES.includes(u.toUpperCase()) && !R.find("SPECIAL_VARS", "@" + u));
        if (missing.length) infos.push(at + ", which also uses " + missing.map((m) => "@" + m).join(", ") + " (not passed here).");
      });
      if ((names[p.name] || []).length > 1) infos.push("The name “" + p.name + "” is also used by workflow " + names[p.name].filter((x) => x !== p.id).join(", ") + ".");
      return { id: p.id, name: p.name, errors, infos };
    });
    return { ok: true, results };
  }

  const api = { findWorkflows, importText, parseWorkflow, parseCondition, parseRequest, parseOp, checkCollection, refresh, countKept };
  WF.importer = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
