/* Small value and JSON helpers shared by the generator and the form. */
(function (root) {
  "use strict";
  const WF = (root.WF = root.WF || {});

  /** "A1, A2" or one per line -> ["A1", "A2"] */
  function list(str) {
    return String(str || "")
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  /** A list with a single entry is written as that entry: ["A1"] -> "A1". */
  function one(arr) {
    return arr.length === 1 ? arr[0] : arr;
  }

  function isNumeric(v) {
    return v !== "" && v !== null && v !== undefined && /^-?\d+(\.\d+)?$/.test(String(v).trim());
  }

  function num(v) {
    return isNumeric(v) ? Number(v) : String(v == null ? "" : v).trim();
  }

  /** Keys used more than once in a list of items. */
  function duplicateKeys(items, getKey) {
    const seen = {};
    const dups = new Set();
    (items || []).forEach((it) => {
      const k = String(getKey(it) || "").trim();
      if (!k) return;
      if (seen[k]) dups.add(k);
      seen[k] = true;
    });
    return dups;
  }

  /** Lenient JSON like Postman: outer { } optional, trailing commas ignored. */
  function parseLooseJson(raw) {
    const s = String(raw == null ? "" : raw).trim();
    if (!s) return { ok: true, value: undefined };
    const candidates = /^[[{]/.test(s) ? [s, "{" + s + "}"] : ["{" + s + "}", s];
    let error = null;
    for (const c of candidates) {
      try {
        return { ok: true, value: JSON.parse(c.replace(/,\s*([}\]])/g, "$1")) };
      } catch (e) {
        if (!error) error = e;
      }
    }
    return { ok: false, error: error ? error.message : "invalid JSON" };
  }

  /** Pretty-print loose JSON. bodyStyle: an object is shown without its outer braces. */
  function beautify(raw, bodyStyle) {
    const res = parseLooseJson(raw);
    if (!res.ok || res.value === undefined) return res;
    const v = res.value;
    const text = JSON.stringify(v, null, 2);
    if (bodyStyle && v && typeof v === "object" && !Array.isArray(v)) {
      return { ok: true, text: text.split("\n").slice(1, -1).map((l) => l.replace(/^ {2}/, "")).join("\n") };
    }
    return { ok: true, text };
  }

  const api = { list, one, isNumeric, num, duplicateKeys, parseLooseJson, beautify };
  WF.json = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
