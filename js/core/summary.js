/* Simple view: a short, readable summary of a generated workflow —
   "Pickup from station @SOURCE", "Request → POST @MAPPING;IPs;LOGIN (feedback_type=pickup_done)".
   Works on the written JSON, so it shows exactly what the workflow does. No DOM. */
(function (root) {
  "use strict";
  const WF = (root.WF = root.WF || {});

  const isPlain = (o) => o !== null && typeof o === "object" && !Array.isArray(o);

  /** "@SOURCE;Source;station" -> "@SOURCE" (the HMI declaration is detail). */
  const LOOKUPS = /^(MAPPING|BARCODE|ORDER)$/;
  function short(v) {
    return String(v).replace(/^@([A-Za-z_][A-Za-z0-9_]*);[^;"]*;[A-Za-z_]+(?:;[^"]*)?$/, (m, name) => (LOOKUPS.test(name) ? m : "@" + name));
  }

  /** "A" | ["A", "B"] | {"0": "A", "operator": "or"} -> "A, B" (with "or" when it applies). */
  function listText(v) {
    if (Array.isArray(v)) return v.map(short).join(", ");
    if (isPlain(v)) {
      const items = Object.keys(v).filter((k) => k !== "operator").map((k) => short(v[k]));
      return items.join(v.operator === "or" ? " or " : ", ");
    }
    return short(v);
  }

  function targetText(t) {
    if (typeof t === "string") return short(t);
    if (!isPlain(t)) return "?";
    const parts = [];
    if ("station" in t) parts.push("station " + listText(t.station));
    if ("stationarea" in t) parts.push("area " + listText(t.stationarea));
    if ("stationorarea" in t) parts.push("station / area " + listText(t.stationorarea));
    if (Array.isArray(t.coordinate)) parts.push("coordinate " + t.coordinate.map((c) => c.x + ", " + c.y).join(" | "));
    if ("!station" in t) parts.push("except station " + listText(t["!station"]));
    if ("!stationarea" in t) parts.push("except area " + listText(t["!stationarea"]));
    if (isPlain(t.not)) parts.push("except " + targetText(t.not));
    return parts.join(", ") || "?";
  }

  const QUANTITY = { batterylevel: "battery", z: "lift height", weight: "weight", load_distance: "load distance", nav_match: "navigation match", secondary_match: "secondary match", load_scan_count: "muted scan rays", idle_time_order: "idle time" };
  const UNITS = { batterylevel: "%", z: " mm", weight: " kg", load_distance: " mm", nav_match: "%", secondary_match: "%", idle_time_order: " s" };

  function ruleText(key, v) {
    const neg = key.startsWith("!");
    const k = neg ? key.slice(1) : key;
    let t;
    if (QUANTITY[k]) t = QUANTITY[k] + " " + v + (UNITS[k] || "");
    else if (k === "occupied") t = v ? "occupied" : "not occupied";
    else if (k === "toggle_on" || k === "toggle_off") t = "toggle " + listText(v) + (k === "toggle_on" ? " on" : " off");
    else if (k === "barrier_active" || k === "barrier_inactive") t = "barrier " + listText(v) + (k === "barrier_active" ? " active" : " inactive");
    else if (k === "on_area") t = "on area " + listText(v);
    else if (k === "serialnumber") t = "vehicle " + listText(v);
    else if (k === "collective") t = "collective " + listText(v);
    else if (k === "request") t = "request " + requestText(v) + " answers";
    else if (k === "agiloxio") t = ioText(v);
    else if (k === "targetage" && isPlain(v)) t = targetText(v.target) + (v.minage != null ? " checked within " + v.minage + " s" : "") + (v.maxage != null ? " not checked for " + v.maxage + " s" : "");
    else if (/^target_(available|occupied|empty)$/.test(k) && isPlain(v)) t = targetText(v.target) + " " + k.slice(7);
    else if (k === "action_agilox_count" && isPlain(v)) t = "vehicles on area " + v.actionid + " " + v.count;
    else if (k === "idle" && isPlain(v)) t = "idle " + v.time + " s";
    else if (k === "time") t = timeText(v);
    else if (k === "schedule") t = scheduleText(v);
    else if (k === "distance" && isPlain(v)) t = "distance " + v.radius + " mm to " + (v.station || "a coordinate");
    else if (k === "expression") t = "(" + (Array.isArray(v) ? v.filter((e) => e.type !== "operator").map((e) => ruleText(e.type, e.value)).join(v.some((e) => e.type === "operator" && e.value === "or") ? " or " : " and ") : "…") + ")";
    else if (typeof v === "boolean") t = k.replace(/_/g, " ") + (v ? "" : " (no)");
    else t = k.replace(/_/g, " ") + " " + (typeof v === "object" ? JSON.stringify(v) : v);
    return (neg ? "NOT " : "") + t;
  }

  const DAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const each = (v) => (Array.isArray(v) ? v : isPlain(v) ? Object.keys(v).map((k) => v[k]) : []);
  const spans = (v) => each(v).map((s) => (isPlain(s) ? s.start + "–" + s.end : Array.isArray(s) ? s.join("–") : String(s))).join(", ");

  /** {"timespan": [{start, end}], "dayofweek": [1, 2]} -> "07:00–10:32 on Mon, Tue" */
  function timeText(v) {
    if (!isPlain(v)) return "at the time " + JSON.stringify(v);
    const days = each(v.dayofweek).map((d) => DAYS[Number(d)] || d);
    const all = days.length === 7;
    return "time " + (spans(v.timespan) || "all day") + (days.length && !all ? " on " + days.join(", ") : "");
  }

  /** {"1": [["06:00", "14:00"]], …} (1 = Monday) -> "Mon 06:00–14:00; Tue …" */
  function scheduleText(v) {
    if (!isPlain(v)) return "on the schedule";
    return "schedule " + Object.keys(v).map((d) => (DAYS[Number(d)] || d) + " " + spans(v[d])).join("; ");
  }

  function conditionText(c) {
    if (!isPlain(c)) return String(c);
    if (Object.keys(c).length === 1 && isPlain(c.condition)) c = c.condition;
    const joiner = c.operator === "or" ? " or " : " and ";
    return Object.keys(c).filter((k) => k !== "operator").map((k) => ruleText(k, c[k])).join(joiner) || "—";
  }

  function ioText(v) {
    if (typeof v === "string") return "IO " + v;
    if (!isPlain(v)) return "IO";
    return Object.keys(v)
      .map((io) => {
        const body = v[io] || {};
        if (typeof body === "string") return "IO " + io + " ← " + body;
        return "IO " + io + " " + Object.keys(body).map((mode) => mode + " " + Object.keys(body[mode] || {}).filter((x) => x !== "operator").map((x) => x + "=" + body[mode][x]).join(", ")).join("; ");
      })
      .join(", ");
  }

  /** "POST @MAPPING;IPs;LOGIN (feedback_type=pickup_done)" — literal body values identify the message. */
  function requestText(r) {
    if (!isPlain(r)) return String(r);
    const method = String(r.method || "post").toUpperCase();
    const body = r.data || r.post;
    let extra = "";
    if (isPlain(body)) {
      const lits = Object.keys(body).filter((k) => typeof body[k] === "string" && !body[k].includes("@")).slice(0, 2);
      if (lits.length) extra = " (" + lits.map((k) => k + "=" + body[k]).join(", ") + ")";
    }
    return method + " " + short(r.uri || "?") + (brief ? "" : extra);
  }

  const METHOD_TEXT = {
    action_skip: "skip this action",
    action_skip2: "skip this and the next action",
    action_done: "finish this action",
    action_done2: "finish this and the next action",
    order_cancel: "cancel the order",
    order_done: "finish the order",
    cancel_and_drop: "cancel and drop here",
    order_retain: "retain the order",
    order_interrupt: "interrupt the order",
    start_button: "wait for the start button"
  };

  function reactionText(v, keys) {
    if (typeof v === "string") {
      const m = v.match(/^action_goto(\d+)$/);
      if (m) return "go to action " + (keys && keys[Number(m[1])] != null ? "#" + keys[Number(m[1])] : "position " + m[1]);
      return METHOD_TEXT[v] || v.replace(/_/g, " ");
    }
    if (!isPlain(v)) return JSON.stringify(v);
    return Object.keys(v)
      .map((k) => {
        const x = v[k];
        if (k === "request") return "request → " + requestText(x);
        if (k === "workflow" && isPlain(x)) return "start workflow " + x.id + (isPlain(x.variables) ? " (" + Object.keys(x.variables).join(", ") + ")" : "");
        if (k === "notification") return "show “" + x + "”";
        if (k === "toggle_on" || k === "toggle_off") return "toggle " + x + (k === "toggle_on" ? " on" : " off");
        if (k === "agiloxio") return ioText(x);
        if (k === "occupation" && isPlain(x)) return "set " + Object.keys(x).map((s) => s + (x[s] ? " occupied" : " empty")).join(", ");
        if (k === "target") return "new target " + targetText(x);
        if (k === "semaphore_acquire" || k === "semaphore_release") return k.replace("_", " ") + " " + listText(x);
        return k.replace(/_/g, " ");
      })
      .join(" + ");
  }

  /** [{ name, text, goto }]; goto: list position the event jumps to (action_gotoN), else null. */
  function eventsText(ev, keys) {
    if (!isPlain(ev)) return [];
    return Object.keys(ev).map((name) => {
      const m = typeof ev[name] === "string" && ev[name].match(/^action_goto(\d+)$/);
      return { name, text: reactionText(ev[name], keys), goto: m ? Number(m[1]) : null };
    });
  }

  const ACTION_HEAD = { pickup: "Pickup from", drop: "Drop at", drive: "Drive to", drive_over: "Drive over", supply: "Supply", dispose: "Dispose" };

  function actionHead(a) {
    const type = a.action;
    if (type === "wait") {
      const parts = [];
      if (a.trigger === "start") parts.push("Wait for the start button");
      else if (a.trigger === "v") parts.push("Wait for a V sign");
      // brief: that there is a condition, not its rules
      if (isPlain(a.condition)) parts.push(brief ? "Wait until a condition is met" : "Wait until " + conditionText(a.condition));
      if (isPlain(a.action_remain)) parts.push(brief ? "Wait while a condition holds" : "Wait while " + conditionText(a.action_remain));
      if (!parts.length) parts.push("Wait " + (a.time != null ? a.time : 60) + " s");
      return parts.join("; ");
    }
    if (ACTION_HEAD[type]) return ACTION_HEAD[type] + " " + (a.target != null ? targetText(a.target) : "(no target)");
    const name = { charge: "Charge", park: "Park", leave_station: "Leave the station", drop_here: "Drop here", single_box: "Drop a single box", reference_lift_current: "Reference the lift current" }[type] || type;
    return name + (a.target != null ? " at " + targetText(a.target) : "");
  }

  function actionDetails(a) {
    const d = [];
    if (brief) {
      // only what matters at a glance: where requests go and barcode reading
      if (isPlain(a.request)) d.push("request → " + requestText(a.request));
      if (a.barcode) d.push("reads a barcode");
      return d;
    }
    if (a.action === "wait" && a.time != null && (a.condition || a.action_remain || a.trigger)) d.push("time " + a.time + " s");
    if (a.target != null && a.action === "wait") d.push("target " + targetText(a.target));
    if (isPlain(a.action_skip)) d.push("skip if " + conditionText(a.action_skip));
    if (isPlain(a.action_skip2)) d.push("skip this and next if " + conditionText(a.action_skip2));
    if (isPlain(a.condition_station)) d.push("before entering: " + conditionText(a.condition_station));
    if (isPlain(a.condition_rotate)) d.push("before rotating: " + conditionText(a.condition_rotate));
    if (isPlain(a.condition_lift)) d.push("before lifting: " + conditionText(a.condition_lift));
    if (a.condition_timeout != null) d.push("condition timeout " + a.condition_timeout + " s");
    if (isPlain(a.request)) d.push("request → " + requestText(a.request));
    if (a.retry != null || a.max_retries != null) d.push("retry" + (a.retry != null ? " every " + a.retry + " s" : "") + (a.max_retries != null ? ", at most " + a.max_retries + " times" : ""));
    if (a.max_speed != null) d.push("max speed " + a.max_speed + " mm/s");
    if (a.ignore_barrier != null) d.push("ignores barrier " + listText(a.ignore_barrier));
    if (a.barcode) d.push("barcode" + (isPlain(a.barcode) && a.barcode.type ? " (" + a.barcode.type + ")" : ""));
    if (a.lock_group) d.push("locks the channel group");
    if (a.lift_height != null) d.push("lift height " + a.lift_height + " mm");
    return d;
  }

  function recipientText(r) {
    if (!isPlain(r)) return null;
    if (isPlain(r["0"])) r = r["0"];
    const parts = [];
    if (r.serialnumber != null) parts.push("vehicle " + listText(r.serialnumber));
    if (r.collective != null) parts.push("collective " + listText(r.collective));
    return parts.join(" or ");
  }

  // brief: the main information only; otherwise every detail
  let brief = false;

  /** Summary of one written workflow. opts.brief: main information only, no condition rules. */
  function summarize(id, wf, opts) {
    brief = !!(opts && opts.brief);
    const o = (wf && wf.order) || {};
    const keys = isPlain(o.action) ? Object.keys(o.action) : [];
    const order = [];
    const rec = recipientText(o.recipient);
    order.push(rec ? "For " + rec : "For any vehicle");
    if (o.priority != null) order.push("priority " + o.priority);
    if (o.repeat != null) order.push("repeat " + short(o.repeat));
    if (o.unique) order.push("only one at a time");
    if (isPlain(o.concurrent)) order.push("at most " + o.concurrent.count + " of class " + short(o.concurrent.class));
    if (o.concurrency != null) order.push("concurrency " + o.concurrency + "%");
    if (!brief) {
      if (isPlain(o.create)) order.push("created when " + conditionText(o.create));
      if (isPlain(o.start)) order.push("starts when " + conditionText(o.start));
      if (o.ignore_barrier != null) order.push("ignores barrier " + listText(o.ignore_barrier));
    }
    return {
      id: String(id),
      name: wf.name,
      disabled: Number(wf.status) === 99,
      order,
      orderEvents: eventsText(o.event, keys),
      actions: keys.map((k, i) => {
        const a = o.action[k] || {};
        return { key: k, index: i, type: a.action, head: actionHead(a), details: actionDetails(a), comment: a.comment || "", events: eventsText(a.event, keys) };
      })
    };
  }

  const api = { summarize, conditionText, targetText, requestText, reactionText, short };
  WF.summary = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
