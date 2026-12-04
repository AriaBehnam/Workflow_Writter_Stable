/* Starting points for common workflows. Each returns a fresh editor state. */
(function (root) {
  "use strict";

  const M = (root.WF && root.WF.model) || require("./model.js");

  function stationTarget(a, stations) {
    a.target.mode = "stations";
    a.target.stations = stations;
    return a;
  }

  function varTarget(a, v) {
    a.target.mode = "variable";
    a.target.varUid = v.uid;
    return a;
  }

  const TEMPLATES = [
    {
      id: "blank",
      name: "Blank workflow",
      desc: "An empty pickup and drop.",
      make() {
        const s = M.newState();
        s.actions.push(M.newAction("pickup"), M.newAction("drop"));
        return s;
      }
    },
    {
      id: "pick-drop-hmi",
      name: "Pickup → Drop (chosen on HMI)",
      desc: "Operator picks source and target station on the HMI.",
      make() {
        const s = M.newState();
        s.meta.name = "Transport";
        const src = M.newVariable("SOURCE", "Pickup source", "station");
        const dst = M.newVariable("DESTINATION", "Drop destination", "station");
        s.variables.push(src, dst);
        s.actions.push(varTarget(M.newAction("pickup"), src), varTarget(M.newAction("drop"), dst));
        return s;
      }
    },
    {
      id: "pick-drop-fixed",
      name: "Pickup → Drop (fixed stations)",
      desc: "Fixed stations, cancels the order if nothing is found.",
      make() {
        const s = M.newState();
        s.meta.name = "Line feed";
        const pick = stationTarget(M.newAction("pickup"), "A1");
        const ev = M.newEvent("no_station_left");
        ev.method = "order_cancel";
        pick.events.push(ev);
        const drop = M.newAction("drop");
        drop.target.mode = "areas";
        drop.target.areas = "Storage";
        s.actions.push(pick, drop);
        return s;
      }
    },
    {
      id: "barcode-wms",
      name: "Barcode → WMS target",
      desc: "Read a barcode on pickup and ask a WMS where to drop.",
      make() {
        const s = M.newState();
        s.meta.name = "Barcode to WMS";
        const src = M.newVariable("SOURCE", "Pickup source", "station");
        s.variables.push(src);
        const pick = varTarget(M.newAction("pickup"), src);
        pick.barcode.on = true;
        pick.barcode.type = "code128";
        const drop = M.newAction("drop");
        drop.target.mode = "expression";
        drop.target.expr = "@REQUEST";
        drop.barcode.on = true;
        drop.request.on = true;
        drop.request.req.uri = "http://192.168.0.100/wms/get_target";
        drop.request.req.method = "get";
        drop.request.req.timeout = { on: true, value: 3000 };
        drop.request.req.data = [M.newPair("barcode", "@BARCODE"), M.newPair("serial", "@SERIALNUMBER")];
        const ev = M.newEvent("no_barcode");
        ev.method = "order_cancel";
        drop.events.push(ev);
        s.actions.push(pick, drop);
        return s;
      }
    },
    {
      id: "notify-wms",
      name: "Transport + notify WMS when done",
      desc: "Pickup and drop, then a request tells the WMS the order is done.",
      make() {
        const s = M.newState();
        s.meta.name = "Transport with feedback";
        const src = M.newVariable("SOURCE", "Pickup source", "station");
        const dst = M.newVariable("DESTINATION", "Drop destination", "station");
        s.variables.push(src, dst);
        s.actions.push(varTarget(M.newAction("pickup"), src), varTarget(M.newAction("drop"), dst));
        const ev = M.newEvent("order_done");
        ev.kind = "request";
        ev.request.uri = "http://192.168.0.100/wms/order_done";
        ev.request.data = [M.newPair("order", "@ORDERID"), M.newPair("vehicle", "@SERIALNUMBER")];
        s.order.events.push(ev);
        return s;
      }
    },
    {
      id: "tour",
      name: "Drive tour",
      desc: "Drive over a waypoint to a station, repeated.",
      make() {
        const s = M.newState();
        s.meta.name = "Tour";
        s.order.repeat = { on: true, value: 5 };
        const a = stationTarget(M.newAction("drive_over"), "WP1");
        const b = stationTarget(M.newAction("drive"), "Standby");
        const w = M.newAction("wait");
        w.time = 30;
        s.actions.push(a, b, w);
        return s;
      }
    },
    {
      id: "charge-low",
      name: "Charge when battery low",
      desc: "Only created when battery is below 30 % and the vehicle is empty.",
      make() {
        const s = M.newState();
        s.meta.name = "Charge";
        s.order.recipient.mode = "self";
        s.order.create.on = true;
        const bat = M.newConditionItem("batterylevel");
        bat.op = "<";
        bat.value = "30";
        const occ = M.newConditionItem("occupied");
        occ.bool = false;
        s.order.create.cond.items.push(bat, occ);
        s.actions.push(M.newAction("charge"));
        return s;
      }
    }
  ];

  root.WF = root.WF || {};
  root.WF.templates = TEMPLATES;
  if (typeof module !== "undefined" && module.exports) module.exports = TEMPLATES;
})(typeof window !== "undefined" ? window : globalThis);
