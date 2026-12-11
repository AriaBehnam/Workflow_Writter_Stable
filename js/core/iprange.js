/* IP ranges for the network scan, read from what is typed:
     192.168.1.20                single address
     192.168.1.1-254             last part from 1 to 254
     192.168.1.10 - 192.168.2.5  from one address to another
     192.168.1.0/24              a subnet (without its network and broadcast address)
     192.168.1.*                 the same as 1-254
   several separated by commas, spaces or new lines. No DOM, also used by the Node tests. */
(function (root) {
  "use strict";
  const WF = (root.WF = root.WF || {});
  const MAX = 4096;

  const toInt = (ip) => {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip).trim());
    if (!m) return null;
    const p = m.slice(1).map(Number);
    if (p.some((x) => x > 255)) return null;
    return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
  };
  const toIp = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");

  /** One part as [from, to] (numbers), or { error }. */
  function part(t) {
    let m;
    if ((m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\*$/.exec(t))) return [toInt(m[1] + ".1"), toInt(m[1] + ".254")];
    if ((m = /^(.+)\/(\d{1,2})$/.exec(t))) {
      const base = toInt(m[1]);
      const bits = Number(m[2]);
      if (base === null || bits > 32) return { error: "“" + t + "” is not a subnet like 192.168.1.0/24." };
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      const net = (base & mask) >>> 0;
      const last = (net + (2 ** (32 - bits) - 1)) >>> 0;
      return bits >= 31 ? [net, last] : [net + 1, last - 1];
    }
    if ((m = /^(.+?)-(.+)$/.exec(t))) {
      const from = toInt(m[1]);
      let to = toInt(m[2]);
      if (to === null && /^\d{1,3}$/.test(m[2]) && from !== null && Number(m[2]) <= 255) to = ((from & 0xffffff00) >>> 0) + Number(m[2]);
      if (from === null || to === null) return { error: "“" + t + "” is not a range like 192.168.1.1-254 or 192.168.1.1-192.168.1.50." };
      return from <= to ? [from, to] : [to, from];
    }
    const one = toInt(t);
    if (one === null) return { error: "“" + t + "” is not an IP address." };
    return [one, one];
  }

  /** { ok, ips: ["192.168.1.1", …] sorted, without doubles } or { ok: false, error }. */
  function parseRange(text) {
    const tokens = String(text || "")
      .replace(/\s*-\s*/g, "-")
      .split(/[\s,;]+/)
      .filter(Boolean);
    if (!tokens.length) return { ok: false, error: "Enter an IP range, e.g. 192.168.1.1-254." };
    const set = new Set();
    for (const t of tokens) {
      const r = part(t);
      if (r.error) return { ok: false, error: r.error };
      if (r[1] - r[0] + 1 + set.size > MAX) return { ok: false, error: "That is more than " + MAX + " addresses; scan a smaller range (e.g. a /20 or less)." };
      for (let n = r[0]; n <= r[1]; n++) set.add(n);
    }
    return { ok: true, ips: Array.from(set).sort((a, b) => a - b).map(toIp) };
  }

  /** From a start box and an end box. With an end: the start is one address and the end a whole
      address (192.168.1.254) or only its last part (254). Without: the start box as parseRange. */
  function parseStartEnd(start, end) {
    const s = String(start || "").trim();
    const e = String(end || "").trim();
    if (!e) return parseRange(s);
    if (!s) return { ok: false, error: "Enter the start address of the range." };
    if (toInt(s) === null) return { ok: false, error: "With an end address, the start must be one address, e.g. 192.168.1.1." };
    if (toInt(e) === null && !/^\d{1,3}$/.test(e)) return { ok: false, error: "“" + e + "” is not an end address (e.g. 192.168.1.254 or 254)." };
    return parseRange(s + "-" + e);
  }

  // ports Chrome never connects to (it fails at once, which would look like an answer)
  const BLOCKED = new Set([1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);

  /** "80, 443" → { ok, ports: [80, 443] } or { ok: false, error }. */
  function parsePorts(text) {
    const list = String(text || "")
      .split(/[\s,;]+/)
      .filter(Boolean);
    if (!list.length) return { ok: false, error: "Enter at least one port, e.g. 80." };
    const ports = [];
    for (const t of list) {
      const n = Number(t);
      if (!/^\d+$/.test(t) || n < 1 || n > 65535) return { ok: false, error: "“" + t + "” is not a port (1 to 65535)." };
      if (BLOCKED.has(n)) return { ok: false, error: "The browser never connects to port " + n + "; choose another one (e.g. 80, 443, 8080)." };
      if (!ports.includes(n)) ports.push(n);
    }
    if (ports.length > 4) return { ok: false, error: "At most 4 ports." };
    return { ok: true, ports };
  }

  const api = { parseRange, parseStartEnd, parsePorts, toInt, toIp, MAX };
  WF.ipRange = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
