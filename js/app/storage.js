/* Promise wrapper around chrome.storage.local, falling back to localStorage
   when the page is opened outside the extension (e.g. as a plain file). */
(function (root) {
  "use strict";

  const hasChrome = typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;

  function get(key, fallback) {
    if (hasChrome) {
      return new Promise((resolve) => {
        chrome.storage.local.get(key, (res) => resolve(res && key in res ? res[key] : fallback));
      });
    }
    try {
      const raw = localStorage.getItem("wfw:" + key);
      return Promise.resolve(raw == null ? fallback : JSON.parse(raw));
    } catch (e) {
      return Promise.resolve(fallback);
    }
  }

  function set(key, value) {
    if (hasChrome) {
      return new Promise((resolve) => chrome.storage.local.set({ [key]: value }, resolve));
    }
    try {
      localStorage.setItem("wfw:" + key, JSON.stringify(value));
    } catch (e) {
      /* storage unavailable: nothing to persist to */
    }
    return Promise.resolve();
  }

  function remove(key) {
    if (hasChrome) return new Promise((resolve) => chrome.storage.local.remove(key, resolve));
    try {
      localStorage.removeItem("wfw:" + key);
    } catch (e) {
      /* nothing stored */
    }
    return Promise.resolve();
  }

  root.WF = root.WF || {};
  root.WF.storage = { get, set, remove };
})(window);
