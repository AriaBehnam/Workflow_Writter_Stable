/* Core vocabulary of the AGILOX Workflow Definition Language (chapter 10):
   the simple and medium parts. Everything is registered in WF.registry so that
   packs can extend it.

   Typed values. Condition rules, attributes and some event reactions store their value
   in a generic item; "type" says which fields are used and how the JSON is written:
     bool        item.bool                      -> true / false
     number      item.value                     -> 12
     string      item.value                     -> "text"
     enum        item.value (def.options)       -> "left"
     opnumber    item.op, item.value, item.value2 -> ">=50" / "40 - 60"
     list        item.names                     -> ["a", "b"]
     listOne     item.names                     -> "a" or ["a", "b"]
     numListOne  item.names                     -> 123 or [123, 456]
     semaphore   item.names                     -> "a" or {"0": "a", "1": "b"}
     json        item.json (def.template)       -> any JSON
     condition   item.cond                      -> condition object
     request     item.req                       -> request object
   Structured types (boxes instead of raw JSON):
     fields         item.f: sub-items with key/label/optional (def.fields) -> { key: value, … };
                    keys may be paths ("coordinate.x"); empty result -> def.emptyValue if set
     stationTarget  item.tkey, item.names       -> { "station" | "stationarea" | "stationorarea": "A1" | [...] }
     indexedNumbers item.names "1200, 1000"     -> { "0": 1200, "1": 1000 }
     boolMap        item.rows [{key, val}]      -> { "A1": false }
     pairs          item.pairs [{k, v}]         -> { "key": "value" }
     coordinates    item.rows [{x, y, angle}]   -> [{ "x": 1, "y": 2, "angle": 9000 }]
     time           item.spans, item.days       -> { "timespan": [...], "dayofweek": [...] }
     schedule       item.sched {day: "06:00-12:00, …"} -> { "1": [["06:00", "12:00"]] }
     ioOutput       item.io, ioMode, ioRows     -> { "conveyor1": { "output": {"8": 1} } } (10.10)
     active         item.activeMode io|request  -> { "agiloxio": … } or { "request": … }
     expression     item.cond                   -> [{ "type": "operator", "value": "or" }, { "type": "z", "value": ">500" }]
     permitted      item.rows [{family, types}] -> { "0": ["1", "6"] }
     surrogate      item.smode false|true|text|station -> false / true / "text" / { "station": "A1" }
   Two special condition types are handled by the core itself: "toggles" and "io". */
(function (root) {
  "use strict";
  const WF = (root.WF = root.WF || {});
  const R = WF.registry || (typeof require === "function" ? require("./registry.js") : null);

  R.add("ACTION_TYPES", [
    // color: the action's colour in the form and the simple view (icons: js/ui/dom.js, or an "icon" path here)
    { value: "pickup", label: "Pickup", needsTarget: true, color: "#22a06b", hint: "Drive to a target and pick up a load." },
    { value: "drop", label: "Drop", needsTarget: true, color: "#e2740f", hint: "Drive to a target and drop the load." },
    { value: "drive", label: "Drive", needsTarget: true, color: "#1d7afc", hint: "Drive to a target and stop there." },
    { value: "drive_over", label: "Drive over", needsTarget: true, color: "#8270db", hint: "Like drive, but done 1000 mm before the target, so the vehicle passes without stopping." },
    { value: "charge", label: "Charge", needsTarget: false, color: "#b38600", hint: "Drive to the nearest charging station." },
    { value: "wait", label: "Wait", needsTarget: false, color: "#626f86", hint: "Wait for a number of seconds (default 60)." }
  ]);

  /* scope: where the manual (10.5) allows the event: "order", "action" or "both"
     ("Events inside of orders are effecting all actions").
     basic: where the simple editor offers it. */
  R.add("EVENTS", [
    { value: "order_created", scope: "order", basic: "order", hint: "Triggered when the order is created." },
    { value: "order_started", scope: "order", basic: "order", hint: "Triggered when the order is started." },
    { value: "order_done", scope: "order", basic: "order", hint: "Triggered when the order is done." },
    { value: "order_canceled", scope: "order", basic: "order", hint: "Triggered when the order is canceled." },
    { value: "action_started", scope: "both", basic: "action", hint: "Triggered when the action starts." },
    { value: "action_done", scope: "action", basic: "action", hint: "Triggered when the action is done." },
    { value: "no_station_left", scope: "both", basic: "action", hint: "No suitable station can be found for the action." },
    { value: "station_empty", scope: "both", basic: "action", hint: "Pickup wanted, but the station is empty (fires before no_station_left)." },
    { value: "station_occupied", scope: "both", basic: "action", hint: "Drop wanted, but the station is occupied (fires before no_station_left)." },
    { value: "carrier_empty", scope: "both", basic: "action", hint: "The carrier became empty within a drop action." },
    { value: "max_retries", scope: "both", basic: "action", hint: "max_retries of the action was exceeded. Turn on Max retries for the action too." },
    { value: "no_barcode", scope: "both", basic: "action", hint: "No barcode information at the start of the action." }
  ]);

  /* actionOnly: jumping between actions makes no sense from an order event.
     onlyEvent: the manual allows the method only in this event. */
  R.add("METHODS", [
    { value: "action_skip", hint: "Skip the current action." },
    { value: "action_done", hint: "Complete the current action and continue with the next one." },
    { value: "action_skip2", hint: "Skip the current and the following action." },
    { value: "action_done2", hint: "Complete the current and the following action." },
    { value: "order_cancel", hint: "Cancel the whole order." },
    { value: "order_done", hint: "Mark the order as done." },
    { value: "action_goto", actionOnly: true, hint: "Jump to another action (by its position in the list, not its id)." }
  ]);

  /* Reactions to an event. Typed reactions (type + optional wrap key) are generic:
     the value is written as { [wrap]: value }, or as the value itself without wrap. */
  R.add("HANDLER_KINDS", [
    { value: "method", label: "Method" },
    { value: "notification", label: "Notification" },
    { value: "toggle", label: "Toggle on/off" },
    { value: "workflow", label: "Start workflow" },
    { value: "request", label: "Webservice request" },
    { value: "agiloxio", label: "AGILOX IO request", type: "ioOutput", wrap: "agiloxio", hint: "Run an AGILOX IO request: set outputs, send commands, or a text such as a @MAPPING lookup (10.10)." }
  ]);

  R.add("VAR_TYPES", [
    { value: "station", label: "Station", targetKey: "station" },
    { value: "stationarea", label: "Station area", targetKey: "stationarea" }
  ]);

  R.add("CONDITION_KINDS", [
    { value: "batterylevel", label: "Battery level (%)", type: "opnumber", unit: "%", op: "<", default: "30", default2: "60" },
    { value: "occupied", label: "Vehicle occupied", type: "bool" },
    { value: "toggle_on", label: "Toggle is ON", type: "toggles" },
    { value: "toggle_off", label: "Toggle is OFF", type: "toggles" },
    { value: "agiloxio", label: "AGILOX IO", type: "io" }
  ]);

  R.add("TARGET_MODES", [
    { value: "stations", label: "Station(s)", hint: "One or more station names, comma separated." },
    { value: "areas", label: "Station area(s)", hint: "One or more station areas, comma separated." },
    { value: "stationorarea", label: "Station or area", hint: '"stationorarea": a mix of stations and station areas, comma separated. Turn on "Keep this order" to use them in the given order (sort: sequential) instead of by distance.' },
    { value: "variable", label: "HMI variable", hint: "The operator chooses the value on the HMI when starting the workflow." },
    { value: "barcode", label: "@BARCODE", hint: 'The target is the barcode read on an earlier pickup. Turn on "Barcode" for this action so it is processed.' },
    { value: "expression", label: "Request / expression", hint: 'Usually @REQUEST: the response of this action\'s webservice request must be a valid target. Turn on "Webservice request" for this action.' }
  ]);

  R.add("SPECIAL_VARS", [
    { value: "@SERIALNUMBER", hint: "Serial number of the vehicle that created the order" },
    { value: "@ORDER.serialnumber", hint: "Serial number of the vehicle executing the order" },
    { value: "@ORDERID", hint: "Current order id of the vehicle" },
    { value: "@BARCODE", hint: "Last barcode determined by the barcode processing" },
    { value: "@REQUEST", hint: "Response of the request defined in the same action" },
    { value: "@RESPONSE.body", hint: "Body of the request response (newer syntax)" }
  ]);

  const schema = {
    // Labels show exactly what is written into the workflow, e.g. ">=50"; "!" means not equal ("!0").
    COMPARE_OPS: [
      { value: "<", label: "<" },
      { value: "<=", label: "<=" },
      { value: ">", label: ">" },
      { value: ">=", label: ">=" },
      { value: "", label: "=" },
      { value: "!", label: "!" },
      { value: "range", label: "between" }
    ],
    // Reading a barcode happens only in pickup actions (10.11.1).
    BARCODE_READ_TYPES: ["", "code128", "code39", "qr", "ean13", "ean8", "isbn10", "isbn13"],
    // In any other action the barcode object processes codes read earlier into @BARCODE (10.11.3).
    BARCODE_PROCESS_TYPES: ["", "code128", "code39", "qr", "gs1-128", "itf", "datamatrix"],
    // Names the manual reserves; user variables must not reuse them.
    RESERVED_VAR_NAMES: ["SERIALNUMBER", "ORDER", "ORDERID", "CURRENT_STATION", "PREV_TARGET", "REQUEST", "RESPONSE", "BARCODE", "MAPPING"],
    // Objects that can carry extra attributes (lists "ATTR.<kind>").
    ATTRIBUTE_KINDS: ["workflow", "order", "action", "target", "request", "barcode"]
  };

  WF.schema = schema;
  if (typeof module !== "undefined" && module.exports) module.exports = schema;
})(typeof window !== "undefined" ? window : globalThis);
