/* Templates dialog and the library: saved workflows in customer folders (P&G, Silgan, …).
   A folder can import a whole collection from the solution and export its workflows
   again as one collection (workflows can be left out of the export). */
(function (WF) {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { h, icon } = WF.dom;
  const LIBRARY_KEY = "library";
  const FOLDERS_KEY = "folders";
  const CURRENT_KEY = "libraryFolder";
  const GENERAL = { id: "", name: "General" };

  let ctx = null; // { getState(), openUids(), replaceWith(state, how), onSaved(state), moveOpen(folder, which(state)), toast(msg), openDialog(id), downloadFile(name, text) }
  let folders = []; // [{ id, name }] without General
  let current = ""; // folder shown in the Library and used for new workflows
  let search = "";
  let tab = "workflows"; // tab of the folder: "workflows" or a pack's tab (registry list "LIBRARY_TABS")

  /** Tabs of a folder: Workflows, plus what packs register as { value, label, render(container, { folder, folderName, refresh }) }. */
  const folderTabs = () => [{ value: "workflows", label: "Workflows" }].concat(WF.registry.options("LIBRARY_TABS"));

  function tabBar() {
    const tabs = folderTabs();
    if (tabs.length < 2) return null;
    return h(
      "div",
      { class: "seg lib-tabs", role: "group", "aria-label": "Folder view" },
      tabs.map((t) => h("button", { type: "button", class: t.value === tab ? "on" : "", "aria-pressed": String(t.value === tab), onClick: () => { tab = t.value; status(); render(); } }, t.label))
    );
  }

  /* ---------- storage ---------- */

  async function getLibrary() {
    const lib = await WF.storage.get(LIBRARY_KEY, []);
    return Array.isArray(lib) ? lib : [];
  }
  const setLibrary = (lib) => WF.storage.set(LIBRARY_KEY, lib);

  async function loadFolders() {
    const list = await WF.storage.get(FOLDERS_KEY, []);
    folders = Array.isArray(list) ? list.filter((f) => f && f.id && f.name) : [];
    current = String((await WF.storage.get(CURRENT_KEY, "")) || "");
    if (!folderById(current)) current = "";
  }
  const saveFolders = () => WF.storage.set(FOLDERS_KEY, folders);
  function setCurrent(id) {
    current = id;
    WF.storage.set(CURRENT_KEY, id);
  }

  const allFolders = () => [GENERAL].concat(folders);
  const folderById = (id) => allFolders().find((f) => f.id === (id || ""));
  /** Name for the breadcrumb; "" for General. */
  const folderName = (id) => (id && folderById(id) ? folderById(id).name : "");
  const currentFolder = () => current;
  const inFolder = (lib, id) => lib.filter((e) => (e.folder || "") === (id || ""));

  function byId(a, b) {
    const x = Number(a.wfId);
    const y = Number(b.wfId);
    if (!isNaN(x) && !isNaN(y) && x !== y) return x - y;
    return String(a.wfId).localeCompare(String(b.wfId)) || String(a.name).localeCompare(String(b.name));
  }

  function newFolder(name) {
    const clean = String(name || "").trim();
    if (!clean) return null;
    const same = folders.find((f) => f.name.toLowerCase() === clean.toLowerCase());
    if (same) return same;
    const f = { id: "f" + WF.model.uid(), name: clean };
    folders.push(f);
    folders.sort((a, b) => a.name.localeCompare(b.name));
    saveFolders();
    return f;
  }

  /* ---------- templates (New) ---------- */

  function pickItem(title, sub, onPick, extra) {
    return h(
      "div",
      { class: "pick-item", role: "button", tabindex: "0", onClick: onPick, onKeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) onPick(); } },
      h("div", { class: "pi-main" }, h("div", { class: "pi-title" }, title), sub ? h("div", { class: "pi-sub" }, sub) : null),
      extra
    );
  }

  function openTemplates() {
    const paste = pickItem("Paste a workflow…", "Paste JSON you wrote yourself and continue editing it as a new workflow.", () => {
      $("dlg-templates").close();
      WF.app.paste.open();
    });
    paste.classList.add("pick-paste");
    $("template-list").replaceChildren(
      paste,
      ...WF.templates.map((t) =>
        pickItem(t.name, t.desc, async () => {
          $("dlg-templates").close();
          const kept = await ctx.replaceWith(t.make(), "new");
          if (!kept) ctx.toast("Started: " + t.name);
        })
      )
    );
    ctx.openDialog("dlg-templates");
  }

  /* ---------- save ---------- */

  /** Save the open workflow into its folder; returns the library entry. silent: no message. */
  async function save(opts) {
    const state = ctx.getState();
    const folder = folderById(state.docFolder) ? state.docFolder || "" : "";
    state.docFolder = folder;
    const lib = await getLibrary();
    const i = lib.findIndex((x) => x.uid === state.docUid);
    const old = i >= 0 ? lib[i] : null;
    const entry = { uid: state.docUid, name: state.meta.name || "Untitled", wfId: state.meta.id, folder, savedAt: Date.now(), exclude: old ? !!old.exclude : false, state: JSON.parse(JSON.stringify(state)) };
    if (i >= 0) lib[i] = entry;
    else lib.unshift(entry);
    await setLibrary(lib);
    ctx.onSaved(state);
    if (!(opts && opts.silent)) {
      const twin = inFolder(lib, folder).find((x) => x.uid !== entry.uid && String(x.wfId) === String(entry.wfId));
      const where = folder ? " in " + folderName(folder) : "";
      ctx.toast(twin ? "Saved. Note: #" + entry.wfId + " is also used by “" + twin.name + "”" + where + "." : "Saved “" + entry.name + "”" + where);
    }
    return entry;
  }

  /* ---------- library dialog ---------- */

  function status(lines, kind) {
    const box = $("lib-status");
    if (!lines || !lines.length) return box.replaceChildren();
    box.className = "lib-status" + (kind ? " " + kind : "");
    box.replaceChildren(h("ul", { class: "paste-notes" }, lines.map((l) => h("li", null, l))));
  }

  function folderList(lib) {
    return [
      ...allFolders().map((f) =>
        h(
          "button",
          { type: "button", class: "lib-folder" + (f.id === current ? " on" : ""), "aria-pressed": String(f.id === current), onClick: () => { setCurrent(f.id); status(); render(); } },
          icon("folder"),
          h("span", { class: "grow" }, f.name),
          h("span", { class: "section-count" }, String(inFolder(lib, f.id).length))
        )
      ),
      h(
        "button",
        {
          type: "button",
          class: "lib-folder add",
          onClick: () => {
            const f = newFolder(prompt("Name of the new folder (e.g. a customer):"));
            if (f) {
              setCurrent(f.id);
              render();
            }
          }
        },
        icon("plus"),
        h("span", null, "New folder")
      )
    ];
  }

  async function renameFolder() {
    const f = folderById(current);
    const name = String(prompt("New name for “" + f.name + "”:", f.name) || "").trim();
    if (!name || name === f.name) return;
    f.name = name;
    await saveFolders();
    render();
    ctx.moveOpen(); // breadcrumb
  }

  async function deleteFolder(lib) {
    const f = folderById(current);
    const n = inFolder(lib, f.id).length;
    if (!confirm("Delete the folder “" + f.name + "”?" + (n ? " Its " + n + " workflow(s) move to General." : ""))) return;
    lib.forEach((e) => {
      if (e.folder === f.id) {
        e.folder = "";
        e.state.docFolder = "";
      }
    });
    await setLibrary(lib);
    folders = folders.filter((x) => x.id !== f.id);
    await saveFolders();
    ctx.moveOpen("", (st) => st.docFolder === f.id);
    setCurrent("");
    render();
  }

  /** Export the included workflows of the folder as one collection: "copy" or "download". */
  async function exportFolder(how) {
    const lib = await getLibrary();
    const entries = inFolder(lib, current).sort(byId);
    const res = WF.collection.buildCollection(entries);
    if (!res.count) return status(["Nothing to export: tick at least one workflow."], "warn");
    const f = folderById(current);
    if (how === "copy") {
      try {
        await navigator.clipboard.writeText(res.text);
      } catch (e) {
        return status(["Copy failed; use Download instead."], "warn");
      }
    } else ctx.downloadFile((f.id ? f.name : "workflows").replace(/[^\w.-]+/g, "_") + "-collection.json", res.text);
    const skipped = entries.length - res.count;
    status(
      [(how === "copy" ? "Copied " : "Downloaded ") + res.count + " workflow(s)" + (skipped ? ", " + skipped + " left out" : "") + ". Paste it in the solution as the whole collection."].concat(res.warnings),
      res.warnings.length ? "warn" : "ok"
    );
  }

  function toolbar(lib, entries) {
    const f = folderById(current);
    const included = entries.filter((e) => !e.exclude).length;
    const setAll = async (on) => {
      const all = await getLibrary();
      inFolder(all, current).forEach((e) => (e.exclude = !on));
      await setLibrary(all);
      render();
    };
    const searchInput = h("input", {
      class: "input lib-search",
      type: "search",
      placeholder: "Search name or #id",
      "aria-label": "Search workflows",
      value: search,
      onInput: (e) => {
        search = e.target.value;
        renderList(lib);
      }
    });
    return [
      h(
        "div",
        { class: "box-row" },
        h("h3", { class: "lib-title" }, f.name),
        f.id ? h("button", { type: "button", class: "icon-btn", "data-tip": "Rename folder", "aria-label": "Rename folder", onClick: renameFolder }, icon("edit")) : null,
        f.id ? h("button", { type: "button", class: "icon-btn danger", "data-tip": "Delete folder", "aria-label": "Delete folder", onClick: () => deleteFolder(lib) }, icon("trash")) : null,
        tabBar(),
        h("span", { class: "grow" }),
        tab === "workflows" ? h("button", { type: "button", class: "btn small", "data-tip": "Paste the whole collection from the solution; it is split into separate workflows", onClick: () => openCollection("") }, icon("upload"), "Import collection") : null
      ),
      entries.length && tab === "workflows"
        ? h(
            "div",
            { class: "box-row" },
            searchInput,
            h("span", { class: "grow" }),
            h("span", { class: "unit" }, included + " of " + entries.length + " in export"),
            h("button", { type: "button", class: "btn small subtle", onClick: () => setAll(included < entries.length) }, included < entries.length ? "Tick all" : "Untick all"),
            h("button", { type: "button", class: "btn small", "data-tip": "Copy the ticked workflows as one collection, to paste into the solution", onClick: () => exportFolder("copy") }, icon("copy"), "Copy collection"),
            h("button", { type: "button", class: "icon-btn", "data-tip": "Download the ticked workflows as one collection (.json)", "aria-label": "Download collection", onClick: () => exportFolder("download") }, icon("download"))
          )
        : null
    ];
  }

  function moveSelect(entry) {
    return h(
      "select",
      {
        class: "select small",
        "aria-label": "Move to folder",
        "data-tip": "Move to another folder",
        onClick: (e) => e.stopPropagation(),
        onChange: async (e) => {
          const to = e.target.value;
          const lib = await getLibrary();
          const it = lib.find((x) => x.uid === entry.uid);
          if (!it) return;
          it.folder = to;
          it.state.docFolder = to;
          await setLibrary(lib);
          ctx.moveOpen(to, (st) => st.docUid === entry.uid);
          ctx.toast("Moved “" + entry.name + "” to " + folderById(to).name);
          render();
        }
      },
      allFolders().map((f) => h("option", { value: f.id, selected: f.id === (entry.folder || "") }, f.name))
    );
  }

  /** Save a copy right below the original: own uid, name "… (copy)", same workflow id and folder. */
  async function duplicate(entry) {
    const lib = await getLibrary();
    const state = JSON.parse(JSON.stringify(entry.state));
    state.docUid = WF.model.uid();
    state.meta.name = (state.meta.name || "Untitled") + " (copy)";
    state.docFolder = entry.folder || "";
    const copy = { uid: state.docUid, name: state.meta.name, wfId: state.meta.id, folder: state.docFolder, savedAt: Date.now(), exclude: true, state };
    const i = lib.findIndex((x) => x.uid === entry.uid);
    lib.splice(i < 0 ? 0 : i + 1, 0, copy);
    await setLibrary(lib);
    ctx.toast("Duplicated as “" + copy.name + "” (left out of the export until you tick it)");
    render();
  }

  async function remove(entry) {
    if (!confirm("Delete “" + entry.name + "” from the library?")) return;
    await setLibrary((await getLibrary()).filter((x) => x.uid !== entry.uid));
    render();
  }

  async function openEntry(entry) {
    $("dlg-library").close();
    if (entry.uid === ctx.getState().docUid) return; // already open
    const state = JSON.parse(JSON.stringify(entry.state));
    state.docFolder = entry.folder || "";
    const kept = await ctx.replaceWith(state, "open");
    if (!kept) ctx.toast("Opened “" + entry.name + "”");
  }

  function row(entry, dupIds, openUids) {
    const include = h("input", {
      type: "checkbox",
      class: "lib-check",
      checked: !entry.exclude,
      "aria-label": "Include “" + entry.name + "” in the folder export",
      "data-tip": "Include in the folder export",
      onClick: (e) => e.stopPropagation(),
      onChange: async (e) => {
        const lib = await getLibrary();
        const it = lib.find((x) => x.uid === entry.uid);
        if (it) it.exclude = !e.target.checked;
        await setLibrary(lib);
        render();
      }
    });
    const sub = ["Saved " + new Date(entry.savedAt).toLocaleString()];
    const item = pickItem(
      h("span", null, h("span", { class: "lib-id" }, "#" + entry.wfId), " ", entry.name, openUids.has(entry.uid) ? h("span", { class: "lozenge blue", "data-tip": "Open in a tab" }, "Open") : null, dupIds.has(String(entry.wfId)) ? h("span", { class: "lozenge warn", "data-tip": "Another workflow in this folder has the same id; only one can be in the export" }, "Same id") : null),
      sub.join(""),
      () => openEntry(entry),
      [
        moveSelect(entry),
        h("button", { type: "button", class: "icon-btn", "data-tip": "Duplicate", "aria-label": "Duplicate " + entry.name, onClick: (e) => { e.stopPropagation(); duplicate(entry); } }, icon("copy")),
        h("button", { type: "button", class: "icon-btn danger", "data-tip": "Delete", "aria-label": "Delete " + entry.name, onClick: (e) => { e.stopPropagation(); remove(entry); } }, icon("trash"))
      ]
    );
    item.prepend(include);
    if (entry.exclude) item.classList.add("excluded");
    return item;
  }

  function renderList(lib) {
    const entries = inFolder(lib, current).sort(byId);
    const q = search.trim().toLowerCase().replace(/^#/, "");
    const shown = q ? entries.filter((e) => String(e.wfId).toLowerCase().includes(q) || String(e.name).toLowerCase().includes(q)) : entries;
    // ids used twice among the ticked workflows (only one can be in the collection)
    const seen = new Map();
    entries.filter((e) => !e.exclude).forEach((e) => seen.set(String(e.wfId), (seen.get(String(e.wfId)) || 0) + 1));
    const dupIds = new Set([...seen].filter(([, n]) => n > 1).map(([id]) => id));
    const openUids = ctx.openUids();
    $("library-list").replaceChildren(
      ...(shown.length
        ? shown.map((e) => row(e, dupIds, openUids))
        : [h("p", { class: "empty" }, entries.length ? "No workflow matches the search." : "Nothing here yet. Save a workflow while this folder is chosen, or use Import collection.")])
    );
  }

  async function render() {
    const lib = await getLibrary();
    $("lib-folders").replaceChildren(...folderList(lib));
    const entries = inFolder(lib, current);
    const own = folderTabs().find((t) => t.value === tab);
    if (!own) tab = "workflows";
    $("lib-toolbar").replaceChildren(...toolbar(lib, entries).filter(Boolean));
    if (tab === "workflows") return renderList(lib);
    const box = h("div", { class: "lib-tab-body" });
    $("library-list").replaceChildren(box);
    own.render(box, { folder: current, folderName: folderById(current).name, refresh: render });
  }

  async function open() {
    // the open workflow's folder is shown first
    const open = ctx.getState();
    if (open && folderById(open.docFolder) && open.docFolder !== current) setCurrent(open.docFolder || "");
    search = "";
    status();
    await render();
    ctx.openDialog("dlg-library");
  }

  /* ---------- import a whole collection into a folder ---------- */

  function fillFolderSelect(selected) {
    const sel = $("col-folder");
    sel.replaceChildren(...allFolders().map((f) => h("option", { value: f.id, selected: f.id === selected }, f.name)), h("option", { value: "__new" }, "New folder…"));
    $("col-new-folder").hidden = true;
  }

  /** Open the import dialog; text: a collection pasted elsewhere (e.g. in Paste). */
  function openCollection(text) {
    fillFolderSelect(current);
    $("col-input").value = text || "";
    $("col-new-folder").value = "";
    $("col-result").replaceChildren();
    $("btn-col-import").hidden = false;
    $("btn-col-done").hidden = true;
    ctx.openDialog("dlg-collection");
    (text ? $("col-folder") : $("col-input")).focus();
  }

  /** Split a collection text into the folder; replace: same workflow id replaces the old entry.
      Returns the split result plus openReplaced (the open workflow was one of them). */
  async function addCollection(text, folder, replace) {
    const lib = await getLibrary();
    const res = WF.collection.splitCollection(text, folder, inFolder(lib, folder), replace);
    if (!res.ok) return res;
    const openUids = ctx.openUids();
    res.openReplaced = false;
    res.entries.forEach((e) => {
      const i = lib.findIndex((x) => x.uid === e.uid);
      if (i >= 0) lib[i] = e;
      else lib.push(e);
      if (openUids.has(e.uid)) res.openReplaced = true;
    });
    await setLibrary(lib);
    setCurrent(folder);
    return res;
  }

  async function importCollection() {
    const text = $("col-input").value;
    const err = (msg) => $("col-result").replaceChildren(h("div", { class: "paste-error" }, msg));
    if (!text.trim()) return err("Paste the collection (or choose a file) first.");
    let folder = $("col-folder").value;
    if (folder === "__new") {
      const f = newFolder($("col-new-folder").value);
      if (!f) return err("Give the new folder a name.");
      folder = f.id;
    }
    const res = await addCollection(text, folder, $("col-replace").checked);
    if (!res.ok) return err(res.error);
    const openReplaced = res.openReplaced;
    const name = folderById(folder).name;
    const notes = [
      res.entries.length + " workflow(s) put into “" + name + "”: " + res.added + " new" + (res.replaced ? ", " + res.replaced + " replaced" : "") + ".",
      res.problems ? res.problems + " of them show checks; open one to see them, or use Paste for a full report." : "No checks found."
    ];
    if (openReplaced) notes.push("A workflow that is open in a tab was replaced in the Library; close its tab and open it again to see the imported version.");
    $("col-result").replaceChildren(h("div", { class: "label" }, "Imported"), h("ul", { class: "paste-notes" }, notes.map((n) => h("li", null, n))));
    fillFolderSelect(folder);
    $("btn-col-import").hidden = true;
    $("btn-col-done").hidden = false;
  }

  /* ---------- backup ---------- */

  async function exportAll() {
    const lib = await getLibrary();
    ctx.downloadFile("workflow-writer-library.json", JSON.stringify({ app: "workflow-writer", version: 2, folders, items: lib }, null, 2));
  }

  function importFile(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(reader.result);
        const items = Array.isArray(data) ? data : data.items;
        if (!Array.isArray(items)) throw new Error("no items");
        (Array.isArray(data.folders) ? data.folders : []).forEach((f) => {
          if (f && f.id && f.name && !folders.some((x) => x.id === f.id)) folders.push({ id: f.id, name: f.name });
        });
        await saveFolders();
        const valid = items.filter((x) => x && x.uid && x.state && x.state.meta && Array.isArray(x.state.actions));
        const lib = await getLibrary();
        valid.forEach((it) => {
          if (!folderById(it.folder)) it.folder = "";
          const i = lib.findIndex((x) => x.uid === it.uid);
          if (i >= 0) lib[i] = it;
          else lib.push(it);
        });
        await setLibrary(lib);
        ctx.toast("Restored " + valid.length + " workflow(s)");
        render();
      } catch (e) {
        ctx.toast("That file is not a Workflow Writer backup");
      }
    };
    reader.readAsText(file);
  }

  /* ---------- setup ---------- */

  async function setup(context) {
    ctx = context;
    $("btn-new").addEventListener("click", openTemplates);
    $("btn-library").addEventListener("click", open);
    $("btn-save").addEventListener("click", () => save());
    $("btn-export").addEventListener("click", exportAll);
    $("btn-import").addEventListener("click", () => $("import-file").click());
    $("import-file").addEventListener("change", (e) => {
      if (e.target.files[0]) importFile(e.target.files[0]);
      e.target.value = "";
    });

    const tip = "Paste everything from the workflow page of the solution (System Database Editor). Each workflow becomes its own entry in the folder. Ids may repeat in other folders.";
    $("col-info").setAttribute("data-tip", tip);
    $("col-info").setAttribute("aria-label", tip);
    $("col-info").append(icon("info"));
    $("col-folder").addEventListener("change", (e) => {
      const isNew = e.target.value === "__new";
      $("col-new-folder").hidden = !isNew;
      if (isNew) $("col-new-folder").focus();
    });
    $("btn-col-file").addEventListener("click", () => $("col-file").click());
    $("col-file").addEventListener("change", (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => ($("col-input").value = String(reader.result || ""));
      reader.readAsText(file);
    });
    $("btn-col-import").addEventListener("click", importCollection);
    $("btn-col-done").addEventListener("click", () => {
      $("dlg-collection").close();
      if ($("dlg-library").open) render();
      else open();
    });

    await loadFolders();
  }

  WF.app = WF.app || {};
  WF.app.library = { setup, save, folderName, currentFolder, openCollection, addCollection, folders: allFolders, newFolder, openState: (state) => ctx.replaceWith(state, "paste"), refresh: () => ($("dlg-library").open ? render() : null) };
})(window.WF);
