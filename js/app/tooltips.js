/* One tooltip for every [data-tip] element, shown above it on hover or focus. */
(function (WF) {
  "use strict";

  function setup(tip) {
    let current = null;

    function show(el) {
      const text = el.getAttribute("data-tip");
      if (!text) return;
      current = el;
      // A modal dialog sits in the top layer, so the tooltip must live inside it to be visible.
      const host = el.closest("dialog[open]") || document.body;
      if (tip.parentNode !== host) host.append(tip);
      tip.textContent = text;
      tip.hidden = false;
      const r = el.getBoundingClientRect();
      const t = tip.getBoundingClientRect();
      let top = r.top - t.height - 6;
      if (top < 4) top = r.bottom + 6;
      tip.style.top = top + "px";
      tip.style.left = Math.max(8, Math.min(r.left + r.width / 2 - t.width / 2, window.innerWidth - t.width - 8)) + "px";
    }

    function hide() {
      current = null;
      tip.hidden = true;
    }

    const tipOf = (e) => e.target.closest && e.target.closest("[data-tip]");
    document.addEventListener("mouseover", (e) => {
      const el = tipOf(e);
      if (el && el !== current) show(el);
      else if (!el && current) hide();
    });
    document.addEventListener("focusin", (e) => {
      const el = tipOf(e);
      if (el) show(el);
      else hide();
    });
    document.addEventListener("pointerdown", (e) => {
      if (!(e.target.closest && e.target.closest(".info"))) hide();
    });
    document.addEventListener("scroll", hide, true);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") hide();
    });
  }

  WF.app = WF.app || {};
  WF.app.tooltips = { setup };
})(window.WF);
