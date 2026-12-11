/* DOM helpers: element builder, icons, info icon with tooltip text. */
(function (WF) {
  "use strict";

  const ICONS = {
    chevron: '<path d="M6 9l6 6 6-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    network: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 000 11H13"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    upload: '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
    folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V5a1 1 0 00-1-1H5a1 1 0 00-1 1v9a1 1 0 001 1h4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.5h.01"/>',
    grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
    // action types
    pickup: '<path d="M12 19V6M6 11l6-6 6 6"/>',
    drop: '<path d="M12 5v13M6 13l6 6 6-6"/>',
    drive: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    drive_over: '<path d="M5 6l6 6-6 6M13 6l6 6-6 6"/>',
    charge: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
    wait: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
    action: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/>'
  };

  // Focus keys let a re-rendered form put the cursor back into the same control.
  let fkCounter = 0;

  function resetFocusKeys() {
    fkCounter = 0;
  }

  function icon(name) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "2");
    s.setAttribute("stroke-linecap", "round");
    s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("aria-hidden", "true");
    // packs can give their action types an icon in the vocabulary ("icon": svg paths)
    const def = !ICONS[name] && WF.registry && WF.registry.find("ACTION_TYPES", name);
    s.innerHTML = ICONS[name] || (def && def.icon) || ICONS.action;
    return s;
  }

  function append(el, children) {
    children.flat(Infinity).forEach((c) => {
      if (c === null || c === undefined || c === false || c === "") return;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    });
  }

  /** h("div", { class, onClick, … }, ...children) */
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    let value;
    if (props) {
      Object.keys(props).forEach((k) => {
        const v = props[k];
        if (v === null || v === undefined || v === false) return;
        if (k === "class") el.className = v;
        else if (k === "value") value = v;
        else if (k === "checked") el.checked = !!v;
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
        else el.setAttribute(k, v === true ? "" : v);
      });
    }
    append(el, children);
    if (value !== undefined) el.value = value;
    if (/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(el.tagName)) el.dataset.fk = String(fkCounter++);
    return el;
  }

  /** (i) icon; the tooltip is drawn by app/tooltips.js for every [data-tip] element. */
  function info(text) {
    if (!text) return null;
    const stop = (e) => e.stopPropagation();
    return h(
      "span",
      {
        class: "info",
        tabindex: "0",
        role: "img",
        "aria-label": text,
        "data-tip": text,
        onClick: stop,
        onKeydown: (e) => {
          if (e.key === "Enter" || e.key === " ") stop(e);
        }
      },
      icon("info")
    );
  }

  function unit(text) {
    return h("span", { class: "unit" }, text);
  }

  WF.dom = { h, append, icon, info, unit, resetFocusKeys };
})(window.WF);
