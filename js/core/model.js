/* Factories for the editor state, plus migration of states saved by older versions.
   The state is plain JSON so it can be saved, loaded and turned into workflow code. */
(function (root) {
  "use strict";
  const WF = (root.WF = root.WF || {});
  const R = () => WF.registry;

  const STATE_VERSION = 3;

  function uid() {
    return Math.random().toString(36).slice(2, 10);
  }

  function newPair(k, v) {
    return { uid: uid(), k: k || "", v: v || "" };
  }

  function newRequest() {
    return {
      uri: "http://",
      // a fixed address chosen with a switch (e.g. the self request); "" = use uri
      preset: "",
      method: "post",
      headers: [],
      timeout: { on: false, value: 2000 },
      interval: { on: false, value: 1000 },
      dataMode: "kv",
      data: [],
      raw: "",
      json: true,
      // body key: "" follows the workflow's "post" body switch; or "data" / "post" for this request
      bodyKey: "",
      // value used when there is no valid response: false / true / a text / a station
      surrogate: { on: false, type: "surrogate", smode: "false", value: "", names: "" },
      extras: []
    };
  }

  function newCondition() {
    // wrap: written as { "condition": { … } } (as some installations write order start / create)
    return { operator: "and", items: [], wrap: false };
  }

  /** One AGILOX IO entry: an input / output number, a state or command name, and a value. */
  function newIoEntry(key, val) {
    return { uid: uid(), key: key == null ? "" : String(key), val: val !== false };
  }

  const LIST_TYPES = ["list", "listOne", "numListOne", "semaphore", "stationTarget", "indexedNumbers"];
  const DEFAULT_SCHEDULE = { 1: "06:00-12:00, 13:00-17:00", 2: "06:00-12:00, 13:00-17:00", 3: "06:00-12:00, 13:00-17:00", 4: "06:00-12:00, 13:00-17:00", 5: "06:00-12:00" };

  /** Generic value holder; see the "typed values" list in schema.js.
      Structured types keep what they need on the item itself, so saved data does not
      depend on the definition that created it. */
  function newTypedItem(def) {
    def = def || {};
    const type = def.type || "string";
    const it = {
      uid: uid(),
      type,
      op: def.op != null ? def.op : ">",
      value: def.default != null && !LIST_TYPES.includes(type) ? String(def.default) : "",
      value2: def.default2 != null ? String(def.default2) : "",
      bool: def.default !== false,
      names: def.default != null && LIST_TYPES.includes(type) ? String(def.default) : "",
      json: def.template || ""
    };
    if (def.numIfPlain) it.numIfPlain = true;
    switch (type) {
      case "stationTarget":
        it.tkey = def.tkey || "station";
        break;
      case "condition":
      case "expression":
        it.cond = newCondition();
        break;
      case "surrogate":
        it.smode = "false";
        break;
      case "permitted":
        it.rows = [{ uid: uid(), family: "0", types: "" }];
        break;
      case "request":
        it.req = newRequest();
        break;
      case "fields":
        it.f = (def.fields || []).map((fd) =>
          Object.assign(newTypedItem(fd), { key: fd.key, label: fd.label || fd.key, optional: !!fd.optional, unit: fd.unit || "", options: fd.options, placeholder: fd.placeholder || "" })
        );
        if ("emptyValue" in def) it.emptyValue = def.emptyValue;
        break;
      case "boolMap":
        it.rows = (def.sample || [["", true]]).map(([k, v]) => newIoEntry(k, v));
        break;
      case "pairs":
        it.pairs = (def.sample || [["", ""]]).map(([k, v]) => newPair(k, v));
        break;
      case "coordinates":
        it.rows = [{ uid: uid(), x: "10000", y: "10000", angle: "9000" }];
        break;
      case "time":
        it.spans = def.spans || "07:00-20:30";
        it.days = def.days || [1, 2, 3, 4, 5];
        break;
      case "schedule":
        it.sched = Object.assign({}, def.sched || DEFAULT_SCHEDULE);
        break;
      case "ioOutput":
      case "active":
        it.io = "";
        it.ioMode = "output";
        it.ioRows = [newIoEntry("8", true)];
        // text mode: io holds the text; ioName (optional) writes it as { "ioName": "text" }
        it.ioName = "";
        if (type === "active") {
          it.activeMode = "io";
          it.req = newRequest();
        }
        break;
    }
    return it;
  }

  function newConditionItem(kind) {
    const def = (R() && R().find("CONDITION_KINDS", kind)) || {};
    return Object.assign(newTypedItem(def), {
      kind: kind || "batterylevel",
      neg: false,
      // toggles
      or: false,
      // AGILOX IO
      io: "",
      ioMode: "input",
      ioEntries: [newIoEntry("0", true)],
      ioOr: false,
      // text mode: { "io": "@MAPPING;…" }, or just "@MAPPING;…" without an IO name
      ioText: ""
    });
  }

  /** An extra attribute (list "ATTR.<kind>") of an object. */
  function newAttribute(def) {
    return Object.assign(newTypedItem(def), { key: def.value });
  }

  function newTarget() {
    // varKey: how a variable target is written: "" = from its type, or station / stationarea / stationorarea
    return { mode: "stations", stations: "", areas: "", mixed: "", sequential: false, varUid: "", varKey: "", expr: "@REQUEST", extras: [] };
  }

  function newEvent(name) {
    return {
      uid: uid(),
      name: name || "no_station_left",
      kind: "method",
      method: "action_skip",
      gotoUid: "",
      text: "",
      toggleOn: true,
      toggleName: "",
      wfId: "",
      wfVars: [],
      request: newRequest(),
      // typed reactions
      type: "",
      wrap: "",
      json: "",
      names: "",
      // further reactions of the same event, e.g. a request and a workflow together
      more: []
    };
  }

  function newAction(type) {
    const def = (R() && R().find("ACTION_TYPES", type || "pickup")) || {};
    return {
      uid: uid(),
      type: type || "pickup",
      needsTarget: !!def.needsTarget,
      // written when on; pickup / drop / drive need it, other actions may have one too (e.g. wait)
      targetOn: !!def.needsTarget,
      collapsed: false,
      comment: "",
      target: newTarget(),
      // wait time in seconds; empty = not written (the vehicle waits 60 s)
      time: "",
      ignoreBarrier: { on: false, value: "" },
      maxSpeed: { on: false, value: 300 },
      retry: { on: false, value: 10 },
      maxRetries: { on: false, value: 3 },
      skip: { on: false, cond: newCondition() },
      skip2: { on: false, cond: newCondition() },
      request: { on: false, req: newRequest() },
      barcode: {
        on: false,
        light: false,
        type: "",
        crop: { on: false, width: 100, height: 50, left: 0, top: 50 },
        extras: []
      },
      events: [],
      extras: []
    };
  }

  function newVariable(name, desc, type) {
    return { uid: uid(), name: name || "", desc: desc || "", type: type || "station", extra: "" };
  }

  function newState() {
    return {
      version: STATE_VERSION,
      meta: { id: "100", name: "New workflow", status: 0, extras: [] },
      output: { mode: "full", stepTen: false, postKey: false },
      variables: [],
      order: {
        priority: { on: false, value: 50 },
        repeat: { on: false, value: 1 },
        concurrency: { on: false, value: 100 },
        unique: { on: false },
        recipient: { mode: "none", serials: "", collectives: "", indexed: false },
        start: { on: false, cond: newCondition() },
        create: { on: false, cond: newCondition() },
        events: [],
        extras: []
      },
      actions: []
    };
  }

  /* ---------- migration ---------- */

  function isPlain(o) {
    return o && typeof o === "object" && !Array.isArray(o);
  }

  /** Fill keys missing in obj from defaults (recursively for plain objects). */
  function fill(defaults, obj) {
    if (!isPlain(obj)) return defaults;
    const out = Object.assign({}, obj);
    Object.keys(defaults).forEach((k) => {
      if (!(k in out)) out[k] = defaults[k];
      else if (isPlain(defaults[k]) && isPlain(out[k])) out[k] = fill(defaults[k], out[k]);
    });
    return out;
  }

  // 1.0.0 had a NOT switch per rule; 1.1 folded it into the rule so the meaning stays the same.
  const OP_INVERSE = { "<": ">=", "<=": ">", ">": "<=", ">=": "<", "": "!", "!": "" };

  function foldNegation(it) {
    switch (it.kind) {
      case "occupied":
        it.bool = !it.bool;
        break;
      case "toggle_on":
      case "toggle_off":
        it.kind = it.kind === "toggle_on" ? "toggle_off" : "toggle_on";
        it.or = !it.or; // not(all on) = any off; not(any on) = all off
        break;
      case "batterylevel":
        if (it.op in OP_INVERSE) it.op = OP_INVERSE[it.op];
        break; // "not between" has no equivalent; the range is kept as is
      case "agiloxio":
        it.ioEntries.forEach((e) => (e.val = !e.val));
        it.ioOr = !it.ioOr;
        break;
    }
    it.neg = false;
  }

  function normalizeConditionItem(item, from) {
    const it = fill(newConditionItem(item && item.kind), item);
    if (!it.type) {
      const def = R() && R().find("CONDITION_KINDS", it.kind);
      it.type = def ? def.type : "string";
    }
    if (it.kind === "agiloxio" && typeof it.entries === "string") {
      // 1.0.0 stored "0=1, 1=1" as text
      const entries = it.entries
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter((s) => s.includes("="))
        .map((s) => {
          const [k, v] = s.split("=");
          const val = v.trim();
          return newIoEntry(k.trim(), !(val === "0" || val === "false"));
        });
      if (entries.length) it.ioEntries = entries;
    }
    delete it.entries;
    if (!Array.isArray(it.ioEntries)) it.ioEntries = [newIoEntry("0", true)];
    if (from < 2 && it.neg) foldNegation(it);
    return normalizeNested(it, from);
  }

  /** Nested conditions and requests inside typed items. */
  function normalizeNested(it, from) {
    if (it.type === "condition" || it.type === "expression") it.cond = normalizeCondition(it.cond, from);
    if (it.type === "request" || it.type === "active") it.req = normalizeRequest(it.req, from);
    return it;
  }

  function normalizeCondition(c, from) {
    const cond = fill(newCondition(), c);
    cond.items = (cond.items || []).map((it) => normalizeConditionItem(it, from));
    return cond;
  }

  function normalizeAttributes(list, from) {
    return (Array.isArray(list) ? list : []).map((x) => {
      return normalizeNested(fill(newAttribute({ value: x.key, type: x.type }), x), from);
    });
  }

  function normalizeRequest(r, from) {
    const req = fill(newRequest(), r);
    req.extras = normalizeAttributes(req.extras, from);
    return req;
  }

  function normalizeEvent(e, from) {
    const ev = fill(newEvent(e && e.name), e);
    ev.request = normalizeRequest(ev.request, from);
    ev.more = (ev.more || []).map((x) => normalizeEvent(x, from));
    return ev.type ? normalizeNested(ev, from) : ev;
  }

  function normalize(s) {
    const from = (s && s.version) || 1;
    // Read the old unique shape ({mode, cls}) before defaults are filled in.
    const rawUnique = (s && s.order && s.order.unique) || {};
    const st = fill(newState(), s);
    st.version = STATE_VERSION;

    delete st.meta.canceltime; // removed in 1.1.0
    st.meta.extras = normalizeAttributes(st.meta.extras, from);

    st.variables = (st.variables || []).map((v) => {
      const nv = fill(newVariable(), v);
      if (from < 3) {
        // 1.2 kept only station / stationarea without a 4th field
        nv.type = nv.type === "stationarea" || nv.type === "stationareafiltered" ? "stationarea" : "station";
        nv.extra = "";
      }
      return nv;
    });

    const o = st.order;
    delete o.id; // removed in 1.1.0 (now an optional extra attribute)
    o.unique = { on: "on" in rawUnique ? !!rawUnique.on : !!(rawUnique.mode && rawUnique.mode !== "off") };
    o.start.cond = normalizeCondition(o.start.cond, from);
    o.create.cond = normalizeCondition(o.create.cond, from);
    o.events = (o.events || []).map((e) => normalizeEvent(e, from));
    o.extras = normalizeAttributes(o.extras, from);

    st.actions = (st.actions || []).map((a) => {
      const na = fill(newAction(a && a.type), a);
      if (!("needsTarget" in (a || {}))) {
        const def = R() && R().find("ACTION_TYPES", na.type);
        na.needsTarget = !!(def && def.needsTarget);
      }
      na.skip.cond = normalizeCondition(na.skip.cond, from);
      na.skip2.cond = normalizeCondition(na.skip2.cond, from);
      na.request.req = normalizeRequest(na.request.req, from);
      na.events = (na.events || []).map((e) => normalizeEvent(e, from));
      na.target.extras = normalizeAttributes(na.target.extras, from);
      na.barcode.extras = normalizeAttributes(na.barcode.extras, from);
      na.extras = normalizeAttributes(na.extras, from);
      return na;
    });
    return st;
  }

  const api = {
    STATE_VERSION, uid, newPair, newRequest, newCondition, newTypedItem, newIoEntry, newConditionItem,
    newAttribute, newTarget, newEvent, newAction, newVariable, newState, normalize
  };
  WF.model = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
