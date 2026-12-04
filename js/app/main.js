/* App start: code pane, copy / download, autosave, resizable panels, and wiring of the
   form, library, settings and tooltips. Packs hook in through WF.registry ("app.start"). */
(function (WF) {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const DRAFT_KEY = "draft";
  const F = WF.ui.form;

  let currentText = "";
  let saveTimer = null;
  let newStep = false; // the next change starts its own undo step (loading a workflow)
  let savedSnap = null; // the open workflow as last saved / loaded, to know if it has unsaved changes

  /* ---------- small UI services ---------- */

  let toastTimer = null;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 1800);
  }

  function openDialog(id) {
    const d = $(id);
    if (d.open) return;
    if (typeof d.showModal === "function") d.showModal();
    else d.setAttribute("open", "");
  }

  /** Every [data-close] button closes its dialog (Templates, Library, Settings). */
  function setupDialogs() {
    document.querySelectorAll("dialog [data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
  }

  function downloadFile(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const safeName = (s) => String(s || "workflow").replace(/[^\w.-]+/g, "_").slice(0, 60);

  /* ---------- code pane ---------- */

  function renderWarnings(warnings) {
    const items = (warnings.length ? warnings : ["No problems found."]).map((w) => {
      const li = document.createElement("li");
      li.textContent = w;
      return li;
    });
    $("warnings-list").replaceChildren(...items);
    const count = $("warnings-count");
    count.textContent = String(warnings.length);
    count.className = "lozenge " + (warnings.length ? "warn" : "success");
  }

  function onStateChange(s) {
    const res = WF.generator.toText(s);
    currentText = res.text;
    WF.highlight.render($("code"), res.text);
    renderWarnings(res.warnings);

    $("crumb-name").textContent = (s.meta.name || "Untitled") + " (#" + s.meta.id + ")";
    $("crumb-folder").textContent = WF.app.library.folderName(s.docFolder) || "Workflows";
    document.querySelectorAll("#mode-seg button").forEach((b) => {
      const on = b.dataset.mode === s.output.mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    $("step-ten").checked = !!s.output.stepTen;
    $("post-key").checked = !!s.output.postKey;

    WF.app.history.record(s, newStep);
    newStep = false;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => WF.storage.set(DRAFT_KEY, F.state), 400);
  }

  function load(s) {
    let st = WF.model.normalize(s);
    if (!st.docUid) st.docUid = WF.model.uid();
    // saved with an older version: parts kept as JSON may be recognised now
    const up = WF.importer.refresh(st);
    if (up) st = WF.model.normalize(up.state);
    newStep = true;
    F.setState(st);
    savedSnap = WF.app.history.snapshot(F.state);
    if (up) {
      savedSnap = null; // counts as a change, so it is saved into the Library
      setTimeout(() => toast(up.fixed === 1 ? "1 part saved as JSON is now recognised. Save to keep it." : up.fixed + " parts saved as JSON are now recognised. Save to keep them."), 50);
    }
  }

  const isDirty = () => !!F.state && WF.app.history.snapshot(F.state) !== savedSnap;

  /** Before the open workflow is replaced: keep unsaved changes in the Library. */
  async function keepCurrent() {
    if (!isDirty()) return null;
    return WF.app.library.save({ silent: true });
  }

  /** Open another workflow: "new" (template), "paste" or "open" (from the Library). */
  async function replaceWith(state, how) {
    const kept = await keepCurrent();
    if (how === "new" || how === "paste") {
      state.docUid = WF.model.uid();
      state.docFolder = WF.app.library.currentFolder(); // saved into the folder chosen last
    }
    // a new workflow takes the last chosen "post" option; a pasted one keeps its own
    if (how === "new") state.output.postKey = !!WF.app.settings.settings.postKey;
    load(state);
    if (kept) toast("“" + kept.name + "” was saved to the Library first. Undo brings it back.");
    return kept;
  }

  /** The open workflow was moved to another folder in the Library (no folder: only refresh). */
  function moveOpen(folder) {
    if (folder !== undefined && F.state) {
      const clean = !isDirty();
      F.state.docFolder = folder;
      if (clean) savedSnap = WF.app.history.snapshot(F.state);
    }
    if (F.state) onStateChange(F.state);
  }

  function undoRedo(redo) {
    const done = redo ? WF.app.history.redo(F.state) : WF.app.history.undo(F.state);
    if (!done) toast(redo ? "Nothing to redo" : "Nothing to undo");
  }

  function updateUndoButtons() {
    $("btn-undo").disabled = !WF.app.history.canUndo();
    $("btn-redo").disabled = !WF.app.history.canRedo();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(currentText);
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = currentText;
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    toast("Workflow copied to clipboard");
  }

  /* ---------- layout ---------- */

  function setupDivider() {
    const divider = $("divider");
    const form = $("form");
    divider.addEventListener("pointerdown", (e) => {
      divider.setPointerCapture(e.pointerId);
      divider.classList.add("dragging");
      const move = (ev) => (form.style.flexBasis = Math.min(75, Math.max(30, (ev.clientX / window.innerWidth) * 100)) + "%");
      const up = () => {
        divider.classList.remove("dragging");
        divider.removeEventListener("pointermove", move);
        divider.removeEventListener("pointerup", up);
      };
      divider.addEventListener("pointermove", move);
      divider.addEventListener("pointerup", up);
    });
  }

  function setupCodePane() {
    $("warnings-chev").append(WF.dom.icon("chevron"));
    $("btn-copy").prepend(WF.dom.icon("copy"));
    $("btn-download").append(WF.dom.icon("download"));
    $("btn-copy").addEventListener("click", copy);
    $("btn-download").addEventListener("click", () => downloadFile("workflow-" + safeName(F.state.meta.id) + "-" + safeName(F.state.meta.name) + ".json", currentText));
    document.querySelectorAll("#mode-seg button").forEach((b) =>
      b.addEventListener("click", () => {
        F.state.output.mode = b.dataset.mode;
        onStateChange(F.state);
      })
    );
    $("step-ten").addEventListener("change", (e) => {
      F.state.output.stepTen = e.target.checked;
      F.render();
    });
    $("post-key").addEventListener("change", (e) => {
      F.state.output.postKey = e.target.checked;
      WF.app.settings.settings.postKey = e.target.checked; // remembered for new workflows
      WF.app.settings.save();
      onStateChange(F.state);
    });
    const flipWarnings = () => $("warnings").classList.toggle("collapsed");
    $("warnings-head").addEventListener("click", flipWarnings);
    $("warnings-head").addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        flipWarnings();
      }
    });
  }

  /* ---------- start ---------- */

  async function start() {
    const version = WF.updater.currentVersion();
    $("app-version").textContent = version === "dev" ? "dev" : "v" + version;

    F.mount($("form"), onStateChange);
    F.onViewChange = (v) => {
      WF.app.settings.settings.view = v; // remembered for next time
      WF.app.settings.save();
    };
    WF.app.tooltips.setup($("tip"));
    setupDialogs();
    setupDivider();
    setupCodePane();
    WF.app.history.setup({ apply: (st) => F.setState(st), update: updateUndoButtons });
    await WF.app.library.setup({ getState: () => F.state, replaceWith, moveOpen, onSaved: (st) => (savedSnap = WF.app.history.snapshot(st)), toast, openDialog, downloadFile });
    WF.app.settings.setup({ openDialog, onChange: () => F.render() });
    WF.app.paste.setup({ replaceWith, toast, openDialog });

    $("btn-undo").append(WF.dom.icon("undo"));
    $("btn-redo").append(WF.dom.icon("redo"));
    $("btn-undo").addEventListener("click", () => undoRedo(false));
    $("btn-redo").addEventListener("click", () => undoRedo(true));

    document.addEventListener("keydown", (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "s") {
        e.preventDefault();
        WF.app.library.save();
      }
      // Inside a text field the browser's own undo applies to the typed text.
      const typing = e.target.closest && e.target.closest("input:not([type=checkbox]), textarea, select");
      if (mod && !typing && (key === "z" || key === "y")) {
        e.preventDefault();
        undoRedo(key === "y" || e.shiftKey);
      }
    });

    const settings = await WF.app.settings.load();
    F.view = settings.view === "simple" ? "simple" : "detailed";
    // Packs restore their own state from the settings before the first render.
    WF.registry.each("app.start", { settings, toast });

    const draft = await WF.storage.get(DRAFT_KEY, null);
    if (draft && draft.meta && Array.isArray(draft.actions)) {
      load(draft);
      // the draft may hold changes from the last session that were never saved
      const saved = (await WF.storage.get("library", [])).find((x) => x.uid === F.state.docUid);
      savedSnap = saved ? WF.app.history.snapshot(WF.model.normalize(saved.state)) : null;
    } else {
      const first = WF.templates.find((t) => t.id === "pick-drop-hmi").make();
      first.docUid = WF.model.uid();
      first.docFolder = WF.app.library.currentFolder();
      first.output.postKey = !!WF.app.settings.settings.postKey;
      load(first);
    }

    WF.app.settings.checkOnStart();
  }

  start();
})(window.WF);
