/* Network scan: which devices in an IP range are online.
   Browsers cannot send real pings (ICMP), so each "packet" is a connection try to the device
   (ports 80 and 443 unless set otherwise). Any answer counts, also "port closed": the device
   is there. No answer within the wait time: offline. Many addresses are tried at the same time,
   so a /24 takes a few seconds. The last settings are remembered. */
(function (WF) {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { h, icon } = WF.dom;
  const KEY = "netScan";
  const SOCKETS = 192; // connections at the same time (Chrome queues more, which would look like no answer)

  let ctx = null; // { openDialog(id), toast(msg) }
  let opts = { range: "", end: "", packets: 1, wait: 1, ports: "80, 443", showOff: false };
  let run = null; // { stop: bool } while scanning
  let results = []; // { ip, sent, got, ms: [], how }
  let total = 0;
  let done = 0;
  let started = 0;

  const save = () => WF.storage.set(KEY, opts);

  /* ---------- trying an address ---------- */

  // A failed fetch does not say why, and the browser fails at once for many reasons (blocked,
  // no route) that look like an answer. The network error of each try comes from webRequest:
  // "refused", "reset", a TLS / certificate error… the device is there; "unreachable", "timed
  // out"… it is not; "blocked" / "access denied": the browser or the computer did not let it out.
  const PERMS = { permissions: ["webRequest"], origins: ["http://*/*", "https://*/*"] };
  const ANSWERED = /REFUSED|RESET|CONNECTION_CLOSED|EMPTY_RESPONSE|SSL|CERT|INVALID_HTTP|INVALID_RESPONSE|RESPONSE_HEADERS|HTTP2|HTTP_1_1|CONTENT_|REDIRECT/;
  const BLOCKED = /BLOCKED|ACCESS_DENIED|UNSAFE_PORT|NOT_ALLOWED/;
  const waiting = new Map(); // url → (result) => void, while a try is under way
  let listening = false;
  let asking = false; // Chrome's permission question is open
  const urlOf = (ip, port) => (port === 443 ? "https://" : "http://") + ip + (port === 80 || port === 443 ? "" : ":" + port) + "/";

  function listen() {
    if (listening) return;
    listening = true;
    const filter = { urls: ["http://*/*", "https://*/*"] };
    const settle = (d, res) => {
      const fn = waiting.get(d.url);
      if (fn) fn(res);
    };
    chrome.webRequest.onResponseStarted.addListener((d) => settle(d, { how: "web" }), filter);
    chrome.webRequest.onErrorOccurred.addListener((d) => {
      const e = String(d.error || "");
      settle(d, ANSWERED.test(e) ? { how: "closed", error: e } : BLOCKED.test(e) ? { how: "blocked", error: e } : { how: null, error: e });
    }, filter);
  }

  /** The app can see why a try failed: webRequest and the addresses allowed. Asks once (needs a click). */
  async function allowed() {
    if (typeof chrome === "undefined" || !chrome.permissions) return false;
    if (!(await chrome.permissions.contains(PERMS))) {
      if (asking) return false;
      asking = true;
      status("Chrome asks once for permission to read data on all websites: the scan only uses it to see whether a device answered. Allow it to scan.");
      try {
        if (!(await chrome.permissions.request(PERMS))) return false;
      } catch (e) {
        return false;
      } finally {
        asking = false;
      }
    }
    if (!chrome.webRequest) return false; // granted now: there after the page is opened again
    listen();
    return true;
  }

  // one connection try to one port: { how: "web" | "closed" | "blocked", port, error } or null
  // (no answer before the wait time, or nothing there)
  function knock(ip, port, signal) {
    const url = urlOf(ip, port);
    return new Promise((resolve) => {
      let done = false;
      const finish = (res) => {
        if (done) return;
        done = true;
        waiting.delete(url);
        resolve(res && res.how ? { ...res, port } : null);
      };
      waiting.set(url, finish);
      signal.addEventListener("abort", () => finish(null));
      fetch(url, { mode: "no-cors", cache: "no-store", credentials: "omit", redirect: "manual", signal }).then(
        () => finish({ how: "web" }),
        // the reason comes from webRequest; if it never does, nothing answered
        () => setTimeout(() => finish(null), 300)
      );
    });
  }

  // one "packet": every port at once, the first answer counts
  async function packet(ip, ports, waitMs) {
    const ctrl = new AbortController();
    const t0 = performance.now();
    const timer = setTimeout(() => ctrl.abort(), waitMs);
    try {
      const tries = ports.map((p) => knock(ip, p, ctrl.signal).then((a) => (a ? { ...a, ms: performance.now() - t0 } : Promise.reject(a))));
      // the first answer counts; "blocked" only when nothing else answered
      const a = await Promise.any(tries.map((t) => t.then((x) => (x.how === "blocked" ? Promise.reject(x) : x))));
      return a;
    } catch (e) {
      const blocked = (e && e.errors ? e.errors : []).find((x) => x && x.how === "blocked");
      return blocked ? { blocked: blocked.error } : null;
    } finally {
      clearTimeout(timer);
      ctrl.abort(); // the other ports are not needed any more
    }
  }

  async function scanOne(ip, o) {
    const r = { ip, sent: 0, got: 0, ms: [], how: null, port: null };
    results.push(r);
    for (let i = 0; i < o.packets && !o.run.stop; i++) {
      r.sent++;
      const a = await packet(ip, o.ports, o.waitMs);
      if (a && a.blocked) r.blocked = a.blocked;
      else if (a) {
        r.got++;
        r.ms.push(a.ms);
        // a web page says more than a refused port
        if (!r.how || a.how === "web") {
          r.how = a.how;
          r.port = a.port;
          r.error = a.error || "";
        }
      }
    }
    done++;
  }

  async function scan() {
    if (run) return;
    const range = WF.ipRange.parseStartEnd($("ns-range").value, $("ns-end").value);
    const ports = WF.ipRange.parsePorts($("ns-ports").value);
    const packets = Math.round(Number($("ns-packets").value));
    const wait = Number($("ns-wait").value);
    const err = !range.ok ? range.error : !ports.ok ? ports.error : !(packets >= 1 && packets <= 10) ? "Packets: 1 to 10." : !(wait >= 0.1 && wait <= 10) ? "Wait: 0.1 to 10 seconds." : "";
    if (err) return status(err, "warn");
    opts = { ...opts, range: $("ns-range").value.trim(), end: $("ns-end").value.trim(), packets, wait, ports: ports.ports.join(", ") };
    save();
    if (!(await allowed())) {
      const inApp = typeof chrome !== "undefined" && chrome.permissions;
      return status(
        !inApp
          ? "The scan works only in the extension: open Workflow Writer from its icon in the Chrome toolbar."
          : chrome.webRequest || !(await chrome.permissions.contains(PERMS))
            ? "The scan needs “read your data on all websites”: only so it can see why a connection to an address failed (device there or not). Press Scan and allow it."
            : "Allowed. Reload this page (F5) once, then press Scan again.",
        "warn"
      );
    }
    run = { stop: false };
    results = [];
    total = range.ips.length;
    done = 0;
    started = performance.now();
    const o = { packets, waitMs: wait * 1000, ports: ports.ports, run };
    const lanes = Math.max(1, Math.min(total, Math.floor(SOCKETS / ports.ports.length)));
    const queue = range.ips.slice();
    const tick = setInterval(draw, 150);
    draw();
    await Promise.all(
      Array.from({ length: lanes }, async () => {
        while (queue.length && !run.stop) await scanOne(queue.shift(), o);
      })
    );
    clearInterval(tick);
    const stopped = run.stop;
    run = null;
    draw(stopped);
  }

  /* ---------- the window ---------- */

  function status(text, kind) {
    $("ns-status").className = "ns-status" + (kind ? " " + kind : "");
    $("ns-status").replaceChildren(...[].concat(text));
  }

  const online = () => results.filter((r) => r.got > 0);
  const byIp = (a, b) => WF.ipRange.toInt(a.ip) - WF.ipRange.toInt(b.ip);
  const avg = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const msText = (r) => {
    if (!r.ms.length) return "";
    const a = avg(r.ms);
    return a < 1 ? "<1 ms" : Math.round(a) + " ms";
  };

  function row(r) {
    const on = r.got > 0;
    const answer = !on ? (r.blocked ? "Blocked (" + r.blocked + ")" : "No answer") : r.how === "web" ? "Web page on port " + r.port : /REFUSED/.test(r.error) ? "Answers (port " + r.port + " closed)" : "Answers on port " + r.port + " (no web page)";
    const url = on && r.how === "web" ? (r.port === 443 ? "https://" : "http://") + r.ip + (r.port === 80 || r.port === 443 ? "" : ":" + r.port) + "/" : "";
    return h(
      "tr",
      { class: on ? "on" : "off" },
      h("td", { class: "mono" }, r.ip),
      h("td", null, h("span", { class: "lozenge " + (on ? "success" : "") }, on ? "Online" : "Offline")),
      h("td", { class: "num" }, r.got + " / " + r.sent),
      h("td", { class: "num" }, msText(r)),
      h("td", null, answer),
      h("td", null, url ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer", "data-tip": "Open " + url }, "Open") : "")
    );
  }

  function draw(stopped) {
    const on = online().sort(byIp);
    const busy = !!run;
    $("ns-scan").hidden = busy;
    $("ns-stop").hidden = !busy;
    $("ns-copy").disabled = !on.length;
    $("ns-bar").hidden = !busy;
    $("ns-bar-fill").style.width = (total ? (done / total) * 100 : 0) + "%";
    const secs = ((performance.now() - started) / 1000).toFixed(1);
    if (busy) status([h("strong", null, String(on.length)), " online · " + done + " of " + total + " addresses tried · " + secs + " s"]);
    else if (results.length) {
      const lines = [h("strong", null, String(on.length)), " of " + done + " addresses online" + (stopped ? " (stopped)" : "") + " · " + secs + " s"];
      // almost everything "answers" only by refusing: something else answers for them
      const refused = on.filter((r) => r.how === "closed").length;
      const doubt = done >= 20 && refused / done > 0.9;
      if (doubt) lines.push(h("br"), "Almost every address answered: a router, VPN or firewall may answer for addresses where nothing is. Check a few with ping.");
      const blocked = results.filter((r) => !r.got && r.blocked);
      if (blocked.length) lines.push(h("br"), blocked.length + " address(es) could not be tried: the browser or this computer blocked the connection (" + blocked[0].blocked + ").");
      status(lines, doubt || blocked.length ? "warn" : on.length ? "ok" : "");
    }
    table(on);
  }

  function table(on) {
    const list = opts.showOff ? results.slice().sort(byIp) : on;
    $("ns-results").replaceChildren(
      list.length
        ? h(
            "table",
            { class: "ns-table" },
            h("thead", null, h("tr", null, ["IP address", "Status", "Answered", "Time", "Answer", ""].map((t, i) => h("th", { class: i === 2 || i === 3 ? "num" : "" }, t)))),
            h("tbody", null, list.map(row))
          )
        : h("p", { class: "empty" }, run ? "No device found yet…" : results.length ? "No device answered." : "Enter a range and press Scan.")
    );
  }

  async function copyOnline() {
    const text = online()
      .sort(byIp)
      .map((r) => r.ip + "\t" + msText(r))
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      ctx.toast("Copied " + online().length + " online address(es)");
    } catch (e) {
      ctx.toast("Copy failed");
    }
  }

  async function open() {
    ctx.openDialog("dlg-netscan");
    if (!results.length) draw();
    $("ns-range").focus();
  }

  async function setup(context) {
    ctx = context;
    const saved = await WF.storage.get(KEY, null);
    if (saved && typeof saved === "object") opts = { ...opts, ...saved };
    $("btn-netscan").append(icon("network"));
    $("btn-netscan").addEventListener("click", open);
    $("ns-range").value = opts.range;
    $("ns-end").value = opts.end || "";
    $("ns-packets").value = String(opts.packets);
    $("ns-wait").value = String(opts.wait);
    $("ns-ports").value = opts.ports;
    $("ns-show-off").checked = !!opts.showOff;
    $("ns-scan").prepend(icon("network"));
    $("ns-scan").addEventListener("click", scan);
    $("ns-stop").addEventListener("click", () => run && (run.stop = true));
    $("ns-copy").prepend(icon("copy"));
    $("ns-copy").addEventListener("click", copyOnline);
    $("ns-show-off").addEventListener("change", (e) => {
      opts.showOff = e.target.checked;
      save();
      draw();
    });
    ["ns-range", "ns-end", "ns-packets", "ns-wait", "ns-ports"].forEach((id) =>
      $(id).addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          scan();
        }
      })
    );
    const tip = "The first address, with the last one in “End”. Without an end: one address (192.168.1.20), a range (192.168.1.1-254), a subnet (192.168.1.0/24), 192.168.1.* or several separated by commas.";
    $("ns-range-info").setAttribute("data-tip", tip);
    $("ns-range-info").setAttribute("aria-label", tip);
    $("ns-range-info").append(icon("info"));
    const ptip = "Browsers cannot send a real ping, so each packet is a connection try to these ports. Any answer, also “port closed”, means the device is there. A device that ignores these ports completely shows as offline.";
    $("ns-ports-info").setAttribute("data-tip", ptip);
    $("ns-ports-info").setAttribute("aria-label", ptip);
    $("ns-ports-info").append(icon("info"));
  }

  WF.app = WF.app || {};
  WF.app.netscan = { setup, open, scan };
})(window.WF);
