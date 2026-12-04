// Customer folders (collection split / export), simple view summary, and condition forms
// found in real installations. Core only.
const test = require("node:test");
const assert = require("node:assert");

require("../js/core/registry.js");
require("../js/core/json.js");
require("../js/core/schema.js");
const M = require("../js/core/model.js");
const G = require("../js/core/generator.js");
const I = require("../js/core/importer.js");
const S = require("../js/core/summary.js");
const C = require("../js/core/collection.js");

const wf = (name, extra) => Object.assign({ name, status: 0, order: { action: { 0: { action: "pickup", target: { station: "@SOURCE;Source;station" } }, 1: { action: "drop", target: { station: "B1" } } } } }, extra);
const COLLECTION = JSON.stringify({ 1: wf("One"), 2: wf("Two"), 10: wf("Ten") }, null, 4);

test("a pasted collection is split into one library entry per workflow, in the chosen folder", () => {
  const res = C.splitCollection(COLLECTION, "pg", [], true);
  assert.ok(res.ok);
  assert.deepStrictEqual(res.entries.map((e) => [e.wfId, e.name, e.folder]), [["1", "One", "pg"], ["2", "Two", "pg"], ["10", "Ten", "pg"]]);
  assert.strictEqual(res.added, 3);
  assert.ok(res.entries.every((e) => e.state.docFolder === "pg" && e.state.docUid === e.uid));
});

test("importing again replaces workflows with the same id and keeps their entry (and export choice)", () => {
  const first = C.splitCollection(COLLECTION, "pg", [], true).entries;
  first[1].exclude = true;
  const again = C.splitCollection(COLLECTION, "pg", first, true);
  assert.strictEqual(again.replaced, 3);
  assert.strictEqual(again.entries[1].uid, first[1].uid);
  assert.strictEqual(again.entries[1].exclude, true);
  // without replace: new entries next to the old ones
  const added = C.splitCollection(COLLECTION, "pg", first, false);
  assert.strictEqual(added.added, 3);
  assert.notStrictEqual(added.entries[0].uid, first[0].uid);
});

test("folder export: one collection of the ticked workflows, like the solution writes it", () => {
  const entries = C.splitCollection(COLLECTION, "pg", [], true).entries;
  entries[1].exclude = true;
  const out = C.buildCollection(entries);
  assert.strictEqual(out.count, 2);
  const parsed = JSON.parse(out.text);
  assert.deepStrictEqual(Object.keys(parsed), ["1", "10"]);
  assert.strictEqual(parsed["10"].name, "Ten");
  assert.match(out.text, /^\{\n {4}"1": \{/); // 4-space indent
  // the same id twice: only one can be in the collection
  const twin = JSON.parse(JSON.stringify(entries[0]));
  twin.name = "Copy";
  const dup = C.buildCollection([entries[0], twin]);
  assert.ok(dup.warnings.some((w) => /Workflow id 1 is used by/.test(w)), dup.warnings.join("\n"));
});

test("simple view: short sentences for actions, conditions, events and requests", () => {
  const w = {
    name: "Brief",
    status: 0,
    order: {
      recipient: { collective: "P2" },
      start: { occupied: false },
      event: { order_canceled: { workflow: { id: 102, variables: { "@serial": "@ORDER.serialnumber" } } } },
      action: {
        0: { action: "pickup", target: { stationarea: "@SOURCE;Source;stationarea" }, retry: 5 },
        5: { action: "wait", condition: { batterylevel: ">=50", "!on_area": "Zone" }, condition_timeout: 2, event: { condition_timeout: "action_goto0" } },
        7: { action: "drop", target: { station: "B1" }, event: { action_started: { request: { uri: "@MAPPING;IPs;LOGIN", data: { feedback_type: "drop_started", id: "@ORDERID" } } } } }
      }
    }
  };
  const s = S.summarize("1002", w);
  assert.deepStrictEqual(s.order.slice(0, 2), ["For collective P2", "starts when not occupied"]);
  assert.strictEqual(s.orderEvents[0].text, "start workflow 102 (@serial)");
  assert.strictEqual(s.actions[0].head, "Pickup from area @SOURCE");
  assert.deepStrictEqual(s.actions[0].details, ["retry every 5 s"]);
  assert.strictEqual(s.actions[1].head, "Wait until battery >=50% and NOT on area Zone");
  assert.strictEqual(s.actions[1].events[0].text, "go to action #0");
  // a @MAPPING lookup is shown whole; literal body values tell which message it is
  assert.strictEqual(s.actions[2].events[0].text, "request → POST @MAPPING;IPs;LOGIN (feedback_type=drop_started)");
});

test("simple view, standard mode: main information only, no condition rules; jumps carry their target", () => {
  const w = {
    name: "Brief",
    status: 0,
    order: {
      start: { batterylevel: ">50" },
      action: {
        0: { action: "wait", condition: { batterylevel: ">=50" }, condition_timeout: 2, event: { condition_timeout: "action_goto2" } },
        1: { action: "pickup", target: { station: "A1" }, retry: 5, request: { uri: "http://wms/next", data: { feedback_type: "x" } } },
        2: { action: "drop", target: { station: "B1" }, event: { action_started: { agiloxio: { PLC: "@MAPPING;IO;open" } } } }
      }
    }
  };
  const s = S.summarize("5", w, { brief: true });
  assert.deepStrictEqual(s.order, ["For any vehicle"]);
  assert.strictEqual(s.actions[0].head, "Wait until a condition is met");
  assert.deepStrictEqual(s.actions[0].details, []);
  assert.deepStrictEqual(s.actions[0].events[0], { name: "condition_timeout", text: "go to action #2", goto: 2 });
  assert.deepStrictEqual(s.actions[1].details, ["request → POST http://wms/next"]);
  assert.strictEqual(s.actions[2].events[0].text, "IO PLC ← @MAPPING;IO;open");
  assert.strictEqual(s.actions[2].events[0].goto, null);
  // full: the rules and details are there
  const full = S.summarize("5", w);
  assert.ok(full.order.includes("starts when battery >50%"));
  assert.strictEqual(full.actions[0].head, "Wait until battery >=50%");
  assert.ok(full.actions[1].details.includes("retry every 5 s"));
});

test("a workflow saved with parts kept as JSON is re-read when they are recognised now", () => {
  const w = { name: "Old", status: 0, order: { start: { agiloxio: "@MAPPING;IO;@SOURCE" }, action: { 0: { action: "drive", target: { station: "A" } } } } };
  const st = I.importText(JSON.stringify({ 9: w })).state;
  // as an older version saved it: the IO rule as raw JSON
  const it = st.order.start.cond.items[0];
  Object.assign(it, { type: "json", json: JSON.stringify("@MAPPING;IO;@SOURCE") });
  st.docUid = "u1";
  st.docFolder = "pg";
  const v = M.newVariable("UNUSED", "kept", "station");
  st.variables.push(v);
  const up = I.refresh(st);
  assert.ok(up && up.fixed === 1);
  assert.strictEqual(up.state.order.start.cond.items[0].type, "io");
  assert.strictEqual(up.state.docUid, "u1");
  assert.strictEqual(up.state.docFolder, "pg");
  assert.ok(up.state.variables.some((x) => x.name === "UNUSED"));
  assert.deepStrictEqual(G.build(up.state).workflow.order.start, w.order.start);
  // nothing to improve: null
  assert.strictEqual(I.refresh(up.state), null);
});

test('"start": { "condition": { … } } is read as rules and written back the same way', () => {
  const w = { name: "W", status: 0, order: { start: { condition: { operator: "and", agiloxio: { GSI_No: { input: { 16: 0, 17: 1 } } } } }, create: { condition: { toggle_on: "CELLA" } }, action: { 0: { action: "drive", target: { station: "A" } } } } };
  const res = I.importText(JSON.stringify({ 7: w }));
  assert.ok(!res.notes.some((n) => /Kept as JSON/.test(n)), res.notes.join(" | "));
  const start = res.state.order.start.cond;
  assert.strictEqual(start.wrap, true);
  assert.deepStrictEqual(start.items.map((x) => [x.kind, x.type, x.io]), [["agiloxio", "io", "GSI_No"]]);
  const back = G.build(res.state).workflow.order;
  assert.deepStrictEqual(back.start, { condition: { agiloxio: { GSI_No: { input: { 16: 0, 17: 1 } } } } });
  assert.deepStrictEqual(back.create, { condition: { toggle_on: "CELLA" } });
});

test("AGILOX IO condition given as text (whole, or per IO name) stays in boxes", () => {
  const named = { agiloxio: { "LOGiN Automation PLC": "@MAPPING;Gate_status_pick;@RESPONSE.body.station" } };
  const w = { name: "W", status: 0, order: { start: { agiloxio: "@MAPPING;IO;@SOURCE" }, create: named, action: { 0: { action: "drive", target: { station: "A" } } } } };
  const res = I.importText(JSON.stringify({ 8: w }));
  assert.ok(!res.notes.some((n) => /Kept as JSON/.test(n)), res.notes.join(" | "));
  const back = G.build(res.state).workflow.order;
  assert.strictEqual(back.start.agiloxio, "@MAPPING;IO;@SOURCE");
  assert.deepStrictEqual(back.create, named);
  // an empty text is a check
  const item = M.newConditionItem("agiloxio");
  item.ioMode = "text";
  const warn = [];
  G.buildCondition({ operator: "and", items: [item] }, warn, "Start");
  assert.ok(warn.some((x) => /enter the AGILOX IO text/.test(x)));
});
