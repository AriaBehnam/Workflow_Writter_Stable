/* "Paste workflow" dialog: paste a workflow written by hand and continue in the form. */
(function (WF) {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { h } = WF.dom;

  let ctx = null; // { replaceWith(state, how), toast(msg), openDialog(id) }

  function showError(msg) {
    $("paste-result").replaceChildren(h("div", { class: "paste-error" }, msg));
  }

  /** The pasted workflow opens as a new one; the one that was open is kept (saved if changed). */
  async function finish(res) {
    const kept = await ctx.replaceWith(res.state, "paste");
    const notes = res.notes.slice();
    if (kept) notes.push("The workflow you had open, “" + kept.name + "”, was saved to the Library first. Undo also brings it back.");
    notes.push("This is a new workflow: Save keeps it in the Library next to your other ones.");
    $("paste-input").value = "";
    $("paste-result").replaceChildren(h("div", { class: "label" }, "Imported"), h("ul", { class: "paste-notes" }, notes.map((n) => h("li", null, n))));
    $("btn-paste-import").hidden = true;
    $("btn-paste-done").hidden = false;
  }

  function importNow() {
    const text = $("paste-input").value;
    if (!text.trim()) return showError("Paste a workflow first.");
    const found = WF.importer.findWorkflows(text);
    if (!found.ok) return showError(found.error);
    if (found.workflows.length === 1) return finish(WF.importer.importText(text));
    showCollection(text, found);
  }

  /** Several workflows (e.g. the whole collection): check them all, then pick one to edit. */
  function showCollection(text, found) {
    const check = WF.importer.checkCollection(text);
    const byId = new Map((check.results || []).map((r) => [r.id, r]));
    const withErrors = (check.results || []).filter((r) => r.errors.length).length;
    const reportText = () =>
      (check.results || [])
        .map((r) => {
          const lines = r.errors.map((e) => "  ERROR " + e).concat(r.infos.map((x) => "  NOTE  " + x));
          return "#" + r.id + " " + r.name + (lines.length ? "\n" + lines.join("\n") : "  OK");
        })
        .join("\n");
    const copy = h(
      "button",
      {
        type: "button",
        class: "btn small",
        onClick: async () => {
          try {
            await navigator.clipboard.writeText(reportText());
            copy.textContent = "Copied";
          } catch (e) {
            copy.textContent = "Copy failed";
          }
          setTimeout(() => (copy.textContent = "Copy report"), 1500);
        }
      },
      "Copy report"
    );
    $("paste-result").replaceChildren(
      h(
        "div",
        { class: "box-row" },
        h("span", { class: "label grow" }, found.workflows.length + " workflows found, " + (withErrors ? withErrors + " with problems" : "no problems found") + ". Pick one to edit."),
        copy,
        h(
          "button",
          {
            type: "button",
            class: "btn small primary",
            "data-tip": "Put every workflow into a customer folder of the Library",
            onClick: () => {
              $("dlg-paste").close();
              WF.app.library.openCollection(text);
            }
          },
          "Save all to a folder…"
        )
      ),
      h(
        "div",
        { class: "pick-list" },
        found.workflows.map((w) => {
          const r = byId.get(w.id) || { errors: [], infos: [] };
          const badge = r.errors.length
            ? h("span", { class: "lozenge warn" }, r.errors.length + (r.errors.length === 1 ? " problem" : " problems"))
            : r.infos.length
              ? h("span", { class: "lozenge" }, r.infos.length + (r.infos.length === 1 ? " note" : " notes"))
              : h("span", { class: "lozenge success" }, "OK");
          const details = !(r.errors.length || r.infos.length)
            ? null
            : h(
              "details",
              { class: "check-details", onClick: (e) => e.stopPropagation() },
              h("summary", null, "Show"),
              h("ul", { class: "paste-notes" }, r.errors.map((x) => h("li", { class: "is-error" }, x)), r.infos.map((x) => h("li", null, x)))
            );
          return h(
            "div",
            { class: "pick-item collection-item", role: "button", tabindex: "0", onClick: () => finish(WF.importer.importText(text, w.id)), onKeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) finish(WF.importer.importText(text, w.id)); } },
            h("div", { class: "pi-main" }, h("div", { class: "pi-title" }, "#" + w.id + "  ·  " + (w.name || "Untitled")), details),
            badge
          );
        })
      )
    );
  }

  function open() {
    $("paste-result").replaceChildren();
    $("btn-paste-import").hidden = false;
    $("btn-paste-done").hidden = true;
    ctx.openDialog("dlg-paste");
    $("paste-input").focus();
  }

  function setup(context) {
    ctx = context;
    $("btn-paste").addEventListener("click", open);
    $("btn-paste-import").addEventListener("click", importNow);
    $("btn-paste-done").addEventListener("click", () => $("dlg-paste").close());
    $("paste-input").addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") importNow();
    });
  }

  WF.app = WF.app || {};
  WF.app.paste = { setup, open };
})(window.WF);
