/* Loaded in <head> before the CSS paints, so the page never flashes the wrong theme.
   The preference ("system" | "light" | "dark") is cached in localStorage by app.js. */
(function () {
  "use strict";
  var pref = "system";
  try {
    pref = localStorage.getItem("wfw:theme") || "system";
  } catch (e) {
    /* storage blocked: follow the system */
  }
  var media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function apply(p) {
    pref = p || pref;
    var dark = pref === "dark" || (pref === "system" && media && media.matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  }

  apply(pref);
  if (media && media.addEventListener) media.addEventListener("change", function () { apply(); });

  window.WF = window.WF || {};
  window.WF.theme = {
    get: function () { return pref; },
    set: function (p) {
      try { localStorage.setItem("wfw:theme", p); } catch (e) { /* not persisted */ }
      apply(p);
    },
    isDark: function () { return document.documentElement.getAttribute("data-theme") === "dark"; }
  };
})();
