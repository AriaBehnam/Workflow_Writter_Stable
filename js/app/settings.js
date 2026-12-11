/* Settings dialog: theme, update check against a public GitHub repository,
   and a slot where packs can add their own panels (registry hook "settings.panel"). */
(function (WF) {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { h, icon } = WF.dom;
  const R = WF.registry;
  const SETTINGS_KEY = "settings";

  const settings = { theme: "system", repo: (WF.config && WF.config.DEFAULT_UPDATE_REPO) || "", autoCheck: true };
  let ctx = null; // { openDialog(id), onChange() }

  function save() {
    return WF.storage.set(SETTINGS_KEY, settings);
  }

  async function load() {
    const saved = await WF.storage.get(SETTINGS_KEY, null);
    if (saved && typeof saved === "object") Object.assign(settings, saved);
    applyTheme(settings.theme || "system");
    return settings;
  }

  /* ---------- theme ---------- */

  function applyTheme(pref) {
    settings.theme = pref;
    WF.theme.set(pref);
    $("btn-theme").replaceChildren(icon(WF.theme.isDark() ? "sun" : "moon"));
    document.querySelectorAll("#theme-seg button").forEach((b) => {
      const on = b.dataset.themePref === pref;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
  }

  /* ---------- updates ---------- */

  function renderUpdateResult(res) {
    const box = $("set-status");
    if (!res.newer) {
      box.replaceChildren(h("div", null, h("span", { class: "lozenge success" }, "Up to date"), " You have the latest version (" + res.current + "). Latest in the repository: " + res.latest.version + "."));
      return;
    }
    const canReload = typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.reload;
    box.replaceChildren(
      h("div", null, h("span", { class: "lozenge blue" }, "Update"), " Version " + res.latest.version + " is available. You have " + res.current + "." + (res.latest.notes ? " " + res.latest.notes : "")),
      h(
        "div",
        { class: "row" },
        h("a", { class: "btn primary", href: res.latest.zip, target: "_blank", rel: "noopener" }, "Download .zip"),
        h("a", { class: "btn", href: res.latest.page, target: "_blank", rel: "noopener" }, "Open on GitHub")
      ),
      h(
        "ol",
        null,
        h("li", null, "Download the .zip and extract it."),
        h("li", null, "Copy the files from inside the extracted folder over your Workflow Writer folder (the one you loaded with “Load unpacked”)."),
        h("li", null, "Press Reload extension. Your library and open tabs are kept.")
      ),
      canReload && h("div", null, h("button", { type: "button", class: "btn", onClick: () => chrome.runtime.reload() }, "Reload extension"))
    );
  }

  async function check(showInDialog) {
    const box = $("set-status");
    if (!settings.repo.trim()) {
      if (showInDialog) box.textContent = "Enter the public GitHub repository first.";
      return null;
    }
    if (showInDialog) box.textContent = "Checking " + settings.repo.trim() + " …";
    try {
      const res = await WF.updater.check(settings.repo);
      if (showInDialog) renderUpdateResult(res);
      return res;
    } catch (e) {
      if (showInDialog) box.textContent = e.message || "The check failed. Are you online?";
      return null;
    }
  }

  function showBanner(res) {
    const banner = $("update-banner");
    banner.replaceChildren(
      h("span", { class: "lozenge blue" }, "Update"),
      h("span", null, "Workflow Writer " + res.latest.version + " is available (you have " + res.current + ")."),
      h("a", { href: res.latest.zip, target: "_blank", rel: "noopener" }, "Download"),
      h("a", { href: "#", onClick: (e) => { e.preventDefault(); open(); renderUpdateResult(res); } }, "How to update"),
      h("span", { class: "grow" }),
      h("button", { type: "button", class: "icon-btn", "aria-label": "Hide", "data-tip": "Hide", onClick: () => (banner.hidden = true) }, "✕")
    );
    banner.hidden = false;
  }

  async function checkOnStart() {
    if (!settings.autoCheck || !settings.repo) return;
    const res = await check(false);
    if (res && res.newer) showBanner(res);
  }

  /* ---------- dialog ---------- */

  function open() {
    $("set-repo").value = settings.repo;
    $("set-autocheck").checked = !!settings.autoCheck;
    $("set-installed").textContent = "Installed: " + WF.updater.currentVersion();
    $("set-status").replaceChildren();
    applyTheme(settings.theme);
    // Panels from extension packs render themselves into the slot.
    const slot = $("settings-extra");
    slot.replaceChildren();
    R.each("settings.panel", slot, { settings, save, changed: () => ctx.onChange() });
    ctx.openDialog("dlg-settings");
  }

  function setup(context) {
    ctx = context;
    $("btn-settings").append(icon("gear"));
    $("btn-settings").addEventListener("click", open);
    $("btn-theme").addEventListener("click", () => {
      applyTheme(WF.theme.isDark() ? "light" : "dark");
      save();
    });
    document.querySelectorAll("#theme-seg button").forEach((b) =>
      b.addEventListener("click", () => {
        applyTheme(b.dataset.themePref);
        save();
      })
    );
    const repoInfo = $("repo-info");
    const tip = "The public repository where new versions are published. Releases (tags like v1.2.0) are used when present, otherwise the version in manifest.json on the main branch.";
    repoInfo.setAttribute("data-tip", tip);
    repoInfo.setAttribute("aria-label", tip);
    repoInfo.append(icon("info"));
    $("set-repo").addEventListener("change", (e) => {
      settings.repo = e.target.value.trim();
      save();
    });
    $("set-autocheck").addEventListener("change", (e) => {
      settings.autoCheck = e.target.checked;
      save();
    });
    $("btn-check").addEventListener("click", () => {
      settings.repo = $("set-repo").value.trim();
      save();
      check(true);
    });
    // Follow the system when "System" is chosen and the OS theme changes.
    if (window.matchMedia) window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(settings.theme));
  }

  WF.app = WF.app || {};
  WF.app.settings = { setup, load, save, checkOnStart, settings };
})(window.WF);
