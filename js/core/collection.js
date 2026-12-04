/* Customer folders: build a whole collection (as pasted into the solution) from saved
   workflows, and split a pasted collection into library entries. No DOM. */
(function (root) {
  "use strict";
  const WF = (root.WF = root.WF || {});
  const req = (p) => (typeof require === "function" ? require(p) : null);
  const M = () => WF.model || req("./model.js");
  const G = () => WF.generator || req("./generator.js");
  const I = () => WF.importer || req("./importer.js");

  /** Library entries -> one collection text { "id": workflow, … } (4-space indent like the solution).
      Entries with exclude: true are left out. Returns { text, count, warnings }. */
  function buildCollection(entries) {
    const out = {};
    const warnings = [];
    const seen = {};
    let count = 0;
    entries.forEach((e) => {
      if (e.exclude) return;
      const res = G().build(M().normalize(JSON.parse(JSON.stringify(e.state))));
      if (seen[res.id]) warnings.push("Workflow id " + res.id + " is used by “" + seen[res.id] + "” and “" + e.name + "”; only the last one is kept.");
      seen[res.id] = e.name;
      if (res.warnings.length) warnings.push("#" + res.id + " " + e.name + ": " + res.warnings.length + (res.warnings.length === 1 ? " check" : " checks") + " (open it to see them).");
      out[res.id] = res.workflow;
      count++;
    });
    // integer ids come first in ascending order, like in the solution; others (e.g. "purge") after
    return { text: JSON.stringify(out, null, 4), count, warnings };
  }

  /** Pasted collection text -> library entries for one folder.
      existing: entries already in that folder; replace: same workflow id replaces the old entry.
      Returns { ok, error?, entries: [new or updated], replaced, added, problems }. */
  function splitCollection(text, folder, existing, replace) {
    const found = I().findWorkflows(text);
    if (!found.ok) return { ok: false, error: found.error, entries: [] };
    const now = Date.now();
    const byId = new Map((existing || []).map((e) => [String(e.wfId), e]));
    let replaced = 0;
    let added = 0;
    let problems = 0;
    const entries = found.workflows.map((w, i) => {
      const res = I().importText(text, w.id);
      const st = res.state;
      const old = replace ? byId.get(String(w.id)) : null;
      st.docUid = old ? old.uid : M().uid();
      st.docFolder = folder;
      if (G().build(st).warnings.length) problems++;
      if (old) replaced++;
      else added++;
      return { uid: st.docUid, name: st.meta.name || "Untitled", wfId: st.meta.id, folder, savedAt: now + i, exclude: old ? !!old.exclude : false, state: st };
    });
    return { ok: true, entries, replaced, added, problems };
  }

  const api = { buildCollection, splitCollection };
  WF.collection = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
