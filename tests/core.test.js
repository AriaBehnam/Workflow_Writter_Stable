// Run with: npm test
const test = require("node:test");
const assert = require("node:assert");

// Core only (no extension packs).
require("../js/core/registry.js");
const J = require("../js/core/json.js");
require("../js/core/schema.js");
const M = require("../js/core/model.js");
const G = require("../js/core/generator.js");
const T = require("../js/core/templates.js");
const U = require("../js/core/updater.js");
const I = require("../js/core/importer.js");

function stationAction(type, station) {
  const a = M.newAction(type);
  a.target.stations = station;
  return a;
}

test("every template builds without warnings except the blank one", () => {
  for (const t of T) {
    const res = G.build(t.make());
    if (t.id === "blank") continue;
    assert.deepStrictEqual(res.warnings, [], t.id);
  }
});

test("variables become full HMI declarations in the target", () => {
  const s = T.find((t) => t.id === "pick-drop-hmi").make();
  const wf = G.build(s).workflow;
  assert.strictEqual(wf.order.action["0"].target.station, "@SOURCE;Pickup source;station");
  assert.strictEqual(wf.order.action["1"].target.station, "@DESTINATION;Drop destination;station");
});

test("stationarea variables use the stationarea key", () => {
  const s = M.newState();
  const v = M.newVariable("AREA", "Choose area", "stationarea");
  s.variables.push(v);
  const p = stationAction("pickup", "A1");
  const a = M.newAction("drop");
  a.target.mode = "variable";
  a.target.varUid = v.uid;
  s.actions.push(p, a);
  assert.deepStrictEqual(G.build(s).workflow.order.action["1"].target, { stationarea: "@AREA;Choose area;stationarea" });
});

test("action_goto uses list position, not the action key", () => {
  const s = M.newState();
  s.output.stepTen = true;
  const a = stationAction("pickup", "A1");
  const b = stationAction("drop", "B1");
  const ev = M.newEvent("no_station_left");
  ev.method = "action_goto";
  ev.gotoUid = b.uid;
  a.events.push(ev);
  s.actions.push(a, b);
  const wf = G.build(s).workflow;
  assert.deepStrictEqual(Object.keys(wf.order.action), ["0", "10"]);
  assert.strictEqual(wf.order.action["0"].event.no_station_left, "action_goto1");
});

test("conditions: operators, range, toggles and IO signals / states", () => {
  const s = M.newState();
  s.order.start.on = true;
  const c = s.order.start.cond;
  c.operator = "or";
  const bat = M.newConditionItem("batterylevel");
  bat.op = "range";
  bat.value = "40";
  bat.value2 = "60";
  const occ = M.newConditionItem("occupied");
  occ.bool = false;
  const tog = M.newConditionItem("toggle_on");
  tog.names = "Charge1, Charge2";
  tog.or = true;
  const io = M.newConditionItem("agiloxio");
  io.io = "conveyor1";
  io.ioEntries = [M.newIoEntry("0", true), M.newIoEntry("3", false)];
  io.ioOr = true;
  c.items.push(bat, occ, tog, io);
  s.actions.push(M.newAction("charge"));
  const res = G.build(s);
  assert.deepStrictEqual(res.warnings, []);
  assert.deepStrictEqual(res.workflow.order.start, {
    operator: "or",
    batterylevel: "40 - 60",
    occupied: false,
    toggle_on: { 0: "Charge1", 1: "Charge2", operator: "or" },
    agiloxio: { conveyor1: { input: { operator: "or", 0: 1, 3: 0 } } }
  });

  io.ioMode = "state";
  io.ioEntries = [M.newIoEntry("readyfordrop", true), M.newIoEntry("occupied", false)];
  assert.deepStrictEqual(G.build(s).workflow.order.start.agiloxio, { conveyor1: { state: { readyfordrop: true, occupied: false } } });
});

test("recipient, unique toggle and order fields", () => {
  const s = M.newState();
  s.order.recipient.mode = "list";
  s.order.recipient.serials = "12345678, 87654321";
  s.order.recipient.collectives = "col1";
  s.order.unique.on = true;
  s.order.priority = { on: true, value: "10" };
  s.order.repeat = { on: true, value: "4" };
  s.order.concurrency = { on: true, value: "100" };
  s.actions.push(M.newAction("charge"));
  const o = G.build(s).workflow.order;
  assert.strictEqual(o.concurrency, 100);
  // one entry is written as a plain value, several as a list
  assert.deepStrictEqual(o.recipient, { serialnumber: [12345678, 87654321], collective: "col1" });
  assert.strictEqual(o.unique, true);
  assert.strictEqual(o.priority, 10);
  assert.strictEqual(o.repeat, 4);
  assert.ok(!("id" in o));
});

test("event scopes: order events only in the order, no action_goto there", () => {
  const order = WF.registry.all("EVENTS").filter((e) => e.basic === "order").map((e) => e.value);
  assert.deepStrictEqual(order.sort(), ["order_canceled", "order_created", "order_done", "order_started"]);

  const s = M.newState();
  const a = stationAction("pickup", "A1");
  a.events.push(M.newEvent("order_done"));
  const ev = M.newEvent("order_done");
  ev.method = "action_goto";
  s.order.events.push(ev, M.newEvent("action_done"));
  s.actions.push(a, stationAction("drop", "B1"));
  const w = G.build(s).warnings.join("\n");
  assert.match(w, /Action 0 .*order_done: this event is only valid in the order/);
  assert.match(w, /Order › event order_done: action_goto can only be used in an action event/);
  assert.match(w, /Order › event action_done: this event is only valid in an action/);
});

test("pickup / drop count mismatch is reported", () => {
  const s = M.newState();
  s.actions.push(stationAction("pickup", "A1"), stationAction("pickup", "A2"), stationAction("drop", "B1"));
  assert.match(G.build(s).warnings.join("\n"), /2 pickups but 1 drop/);
  s.actions.push(stationAction("drop", "B2"));
  assert.doesNotMatch(G.build(s).warnings.join("\n"), /pickups but/);
});

test("warnings catch common mistakes", () => {
  const s = M.newState();
  s.meta.id = "1a";
  const a = M.newAction("pickup");
  a.events.push(M.newEvent("max_retries"));
  s.actions.push(a);
  const w = G.build(s).warnings.join("\n");
  assert.match(w, /id must be an integer/);
  assert.match(w, /at least one station/);
  assert.match(w, /max_retries event only fires/);
});

test("states saved by 1.0.0 are migrated", () => {
  const old = M.newState();
  old.meta.canceltime = { on: true, value: 3 };
  old.order.id = { on: true, value: "5" };
  old.order.unique = { mode: "class", cls: "x" };
  old.variables.push({ uid: "v1", name: "S", desc: "Src", type: "stationfiltered", extra: "/^A/" });
  const a = stationAction("pickup", "A1");
  a.skip.on = true;
  a.skip.cond.items.push({ uid: "c1", kind: "agiloxio", neg: false, io: "io1", ioMode: "input", entries: "0=1, 2=0", ioOr: false });
  old.actions.push(a);
  const b = stationAction("drop", "B1");
  b.skip.on = true;
  b.skip.cond.items.push(
    { uid: "c2", kind: "occupied", neg: true, bool: false },
    { uid: "c3", kind: "toggle_on", neg: true, names: "T1" },
    { uid: "c4", kind: "batterylevel", neg: true, op: "<", value: "30" },
    { uid: "c5", kind: "agiloxio", neg: true, io: "io2", ioMode: "input", entries: "0=1, 1=1", ioOr: false }
  );
  old.actions.push(b);
  old.version = 1; // saved by 1.0.0
  const st = M.normalize(JSON.parse(JSON.stringify(old)));
  assert.strictEqual(st.version, M.STATE_VERSION);
  assert.ok(!("canceltime" in st.meta));
  assert.ok(!("id" in st.order));
  assert.deepStrictEqual(st.order.unique, { on: true });
  assert.strictEqual(st.variables[0].type, "station");
  assert.strictEqual(st.variables[0].extra, "");
  const item = st.actions[0].skip.cond.items[0];
  assert.strictEqual(item.neg, false);
  assert.strictEqual(item.type, "io");
  assert.deepStrictEqual(item.ioEntries.map((e) => [e.key, e.val]), [["0", true], ["2", false]]);
  assert.deepStrictEqual(G.build(st).workflow.order.action["0"].action_skip, { agiloxio: { io1: { input: { 0: 1, 2: 0 } } } });
  // NOT is folded into the rule, so the meaning does not change.
  assert.deepStrictEqual(G.build(st).workflow.order.action["1"].action_skip, {
    occupied: true,
    toggle_off: "T1",
    batterylevel: ">=30",
    agiloxio: { io2: { input: { operator: "or", 0: 0, 1: 0 } } }
  });
});

test("fragment output drops the outer braces", () => {
  const s = T.find((t) => t.id === "charge-low").make();
  s.output.mode = "fragment";
  const text = G.toText(s).text;
  assert.ok(text.startsWith('"100": {'));
  assert.ok(text.endsWith("}"));
  assert.deepStrictEqual(JSON.parse("{" + text + "}")["100"].order.action["0"], { action: "charge" });
});

test("updater parses repos and compares versions", () => {
  assert.deepStrictEqual(U.parseRepo("acme/workflow-writer"), { owner: "acme", repo: "workflow-writer" });
  assert.deepStrictEqual(U.parseRepo("https://github.com/acme/workflow-writer.git"), { owner: "acme", repo: "workflow-writer" });
  assert.strictEqual(U.parseRepo("not a repo"), null);
  assert.ok(U.isNewer("1.2.0", "1.1.9"));
  assert.ok(U.isNewer("v1.10.0", "1.9.0"));
  assert.ok(!U.isNewer("1.1.0", "1.1.0"));
});

test("targets: single entries are plain values, stationorarea with sequential sort", () => {
  const s = M.newState();
  const a = stationAction("pickup", "A1");
  const b = M.newAction("drop");
  b.target.mode = "stationorarea";
  b.target.mixed = "C1, B, D2";
  b.target.sequential = true;
  s.actions.push(a, b);
  const act = G.build(s).workflow.order.action;
  assert.deepStrictEqual(act["0"].target, { station: "A1" });
  assert.deepStrictEqual(act["1"].target, { stationorarea: ["C1", "B", "D2"], sort: "sequential" });
});

test("raw body: braces optional, trailing commas ignored, beautify drops outer braces", () => {
  const body = '"feedback_type": "order_canceled",\n "id": "@ORDERID",\n "vehicle": "@SERIALNUMBER",';
  assert.deepStrictEqual(J.parseLooseJson(body).value, { feedback_type: "order_canceled", id: "@ORDERID", vehicle: "@SERIALNUMBER" });
  assert.deepStrictEqual(J.parseLooseJson('{"a": [1, 2,],}').value, { a: [1, 2] });
  assert.strictEqual(J.parseLooseJson('"a": ').ok, false);
  assert.strictEqual(J.beautify('{"a":1,"b":{"c":true}}', true).text, '"a": 1,\n"b": {\n  "c": true\n}');
});

test("request: interval, raw body and duplicate keys", () => {
  const s = M.newState();
  const ev = M.newEvent("order_canceled");
  ev.kind = "request";
  ev.request.uri = "http://143.19.197.28:8500/feedback";
  ev.request.timeout = { on: true, value: "2000" };
  ev.request.interval = { on: true, value: "1000" };
  ev.request.dataMode = "raw";
  ev.request.raw = '"feedback_type": "order_canceled", "id": "@ORDERID"';
  ev.request.headers = [M.newPair("token", "a"), M.newPair("token", "b")];
  s.order.events.push(ev);
  s.actions.push(M.newAction("charge"));
  const res = G.build(s);
  assert.deepStrictEqual(res.workflow.order.event.order_canceled.request, {
    uri: "http://143.19.197.28:8500/feedback",
    headers: { token: "b" },
    method: "post",
    timeout: 2000,
    interval: 1000,
    data: { feedback_type: "order_canceled", id: "@ORDERID" },
    json: true
  });
  assert.match(res.warnings.join("\n"), /headers: key 'token' is used twice/);
  ev.request.raw = '"broken": ';
  assert.match(G.build(s).warnings.join("\n"), /raw data is not valid JSON/);
});

test("request defaults: timeout 2000 ms, interval 1000 ms", () => {
  const r = M.newRequest();
  assert.deepStrictEqual([r.timeout.value, r.interval.value], [2000, 1000]);
});

test("variables written in fields are found (special ones flagged); switched-off options are not", () => {
  const s = M.newState();
  const a = M.newAction("pickup");
  a.target.stations = "@SOURCE";
  a.request.on = true;
  a.request.req.data = [M.newPair("token", "{{@TOKEN}}"), M.newPair("vehicle", "@SERIALNUMBER"), M.newPair("dest", "@DEST;Destination;station")];
  const off = M.newAction("drop");
  off.target.stations = "B1";
  off.request.req.data = [M.newPair("x", "@HIDDEN")]; // request switched off
  s.actions.push(a, off);
  const found = G.scanVariables(s);
  assert.deepStrictEqual(found.filter((u) => !u.special).map((u) => u.name).sort(), ["DEST", "SOURCE", "TOKEN"]);
  assert.deepStrictEqual(found.filter((u) => u.special).map((u) => u.name), ["SERIALNUMBER"]);
  const dest = found.find((u) => u.name === "DEST");
  assert.deepStrictEqual([dest.desc, dest.type, dest.where], ["Destination", "station", ["Action 0"]]);
});

test("mapping lookups: group, key, entries needed and what the value is used for", () => {
  const s = M.newState();
  const ev = M.newEvent("order_created");
  ev.kind = "request";
  ev.request.uri = "@MAPPING;IPs;LOGIN";
  s.order.events.push(ev);
  const w = M.newAction("wait");
  w.skip.on = true;
  const tog = M.newConditionItem("toggle_off");
  tog.names = "@MAPPING;BYPASS_LOGIN;@ORDER.serialnumber";
  w.skip.cond.items.push(tog);
  const d = M.newAction("drop");
  d.target.mode = "expression";
  d.target.expr = "@MAPPING;target;@BARCODE";
  const off = M.newAction("drive");
  off.target.stations = "A1";
  off.request.req.uri = "@MAPPING;IPs;HIDDEN"; // request switched off
  s.actions.push(w, d, off);
  const map = G.scanMappings(s);
  assert.deepStrictEqual(
    map.map((u) => [u.group, u.key, u.dynamic, u.purposes.join("/"), u.where.join(",")]),
    [
      ["IPs", "LOGIN", false, "URL of the web service", "Order"],
      ["BYPASS_LOGIN", "@ORDER.serialnumber", true, "toggle name", "Action 0"],
      ["target", "@BARCODE", true, "target (station / station area)", "Action 1"]
    ]
  );
  assert.strictEqual(map[1].keyNote, "one entry per vehicle serial number");
  assert.strictEqual(map[2].keyNote, "one entry per barcode value");
});

test("paste a workflow: core options are read into the form, unknown ones kept as JSON", () => {
  const text = `"21": {
    "name": "Transport", "status": 0,
    "order": {
      "priority": 10, "unique": true,
      "recipient": { "collective": ["col1", "col2"] },
      "create": { "batterylevel": "<30", "occupied": false },
      "event": { "order_done": { "request": { "uri": "http://wms/done", "data": { "id": "@ORDERID" }, "json": true } } },
      "action": {
        "0": { "action": "pickup", "target": { "station": "@SOURCE;Pickup source;station" }, "max_speed": 300 },
        "1": { "action": "drop", "target": { "stationarea": ["Storage"] }, "action_skip": { "agiloxio": { "io1": { "state": { "ready": true } } } } },
        "2": { "action": "park", "lift_height": 300 }
      }
    }
  },`;
  const res = I.importText(text);
  assert.ok(res.ok, res.error);
  const st = res.state;
  assert.deepStrictEqual([st.meta.id, st.order.priority.on, st.order.unique.on, st.order.recipient.collectives], ["21", true, true, "col1, col2"]);
  assert.deepStrictEqual(st.variables.map((v) => v.name), ["SOURCE"]);
  assert.strictEqual(st.actions[1].skip.cond.items[0].type, "io");
  // without an extension pack "park" and "lift_height" are unknown: kept and written as is
  assert.ok(res.notes.some((n) => /Kept as JSON.*lift_height/.test(n)));
  const out = G.build(st).workflow;
  assert.strictEqual(out.order.action["2"].action, "park");
  assert.strictEqual(out.order.action["2"].lift_height, 300);
  assert.deepStrictEqual(out.order.action["1"].action_skip, { agiloxio: { io1: { state: { ready: true } } } });
  assert.deepStrictEqual(out.order.event.order_done.request.data, { id: "@ORDERID" });
});

test('a variable target can be written as "stationorarea" and is read back that way', () => {
  const s = M.newState();
  const v = M.newVariable("TARGET", "Target", "station");
  s.variables.push(v);
  const a = M.newAction("drop");
  a.target.mode = "variable";
  a.target.varUid = v.uid;
  a.target.varKey = "stationorarea";
  s.actions.push(M.newAction("pickup"), a);
  s.actions[0].target.stations = "A1";
  const out = G.build(s).workflow;
  assert.deepStrictEqual(out.order.action["1"].target, { stationorarea: "@TARGET;Target;station" });
  a.target.varKey = "";
  assert.deepStrictEqual(G.build(s).workflow.order.action["1"].target, { station: "@TARGET;Target;station" });

  const back = I.importText(JSON.stringify({ 3: out })).state;
  assert.strictEqual(back.actions[1].target.mode, "variable");
  assert.strictEqual(back.actions[1].target.varKey, "stationorarea");
  assert.deepStrictEqual(back.variables.map((x) => x.name), ["TARGET"]);
});
