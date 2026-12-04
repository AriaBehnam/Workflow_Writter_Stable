/* Central registry: every choice the editor offers (actions, events, condition rules,
   attributes …) is a list entry here, and optional packs can add entries or hooks.
   The core reads only from the registry, so it never needs to know which packs exist.

   Entry flags:
     dev: true   offered only while the registry's dev flag is on (see setDev)
*/
(function (root) {
  "use strict";
  const WF = (root.WF = root.WF || {});
  if (WF.registry) return;

  const lists = {};
  const hooks = {};
  let devEnabled = false;

  const registry = {
    /** Add entries to a named list. */
    add(name, entries) {
      (lists[name] = lists[name] || []).push(...entries);
    },
    /** Every entry, also the ones not offered right now (used to read existing data). */
    all(name) {
      return lists[name] || [];
    },
    /** Entries offered in the UI right now. */
    options(name) {
      return this.all(name).filter((e) => !e.dev || devEnabled);
    },
    find(name, value) {
      return this.all(name).find((e) => e.value === value);
    },
    /** Register a hook function. */
    on(name, fn) {
      (hooks[name] = hooks[name] || []).push(fn);
    },
    has(name) {
      return !!(hooks[name] && hooks[name].length);
    },
    /** Call every hook. */
    each(name, ...args) {
      (hooks[name] || []).forEach((fn) => fn(...args));
    },
    isDev() {
      return devEnabled;
    },
    setDev(on) {
      devEnabled = !!on;
    }
  };

  WF.registry = registry;
  if (typeof module !== "undefined" && module.exports) module.exports = registry;
})(typeof window !== "undefined" ? window : globalThis);
