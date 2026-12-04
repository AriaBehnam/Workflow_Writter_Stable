/* Form context: owns the editor state and the render cycle.
   - refresh(): a value changed; update live bits and the code view
   - render():  structure changed (toggle, add/remove); rebuild the form */
(function (WF) {
  "use strict";
  const { append, resetFocusKeys } = WF.dom;

  let formEl = null;
  let onChange = () => {};
  let liveFns = [];

  const form = {
    state: null,
    collapsed: {},
    // "detailed" (every setting) or "simple" (a short read-out); not part of the workflow
    view: "detailed",
    onViewChange: null,

    setView(v) {
      if (form.view === v) return;
      form.view = v;
      if (formEl) formEl.scrollTop = 0;
      form.render();
      if (form.onViewChange) form.onViewChange(v);
    },

    mount(el, changeHandler) {
      formEl = el;
      onChange = changeHandler || onChange;
    },

    setState(s) {
      form.state = s;
      form.render();
    },

    get root() {
      return formEl;
    },

    /** Run fn now and again on every refresh (for summaries, badges, duplicate marks). */
    live(fn) {
      liveFns.push(fn);
      fn();
    },

    refresh() {
      liveFns.forEach((fn) => fn());
      onChange(form.state);
    },

    render() {
      if (!formEl || !form.state) return;
      const scroll = formEl.scrollTop;
      const active = document.activeElement;
      const focusKey = active && active.dataset ? active.dataset.fk : null;
      resetFocusKeys();
      liveFns = [];
      const frag = document.createDocumentFragment();
      append(frag, WF.ui.sections.all());
      formEl.replaceChildren(frag);
      formEl.scrollTop = scroll;
      if (focusKey) {
        const el = formEl.querySelector('[data-fk="' + focusKey + '"]');
        if (el) el.focus({ preventScroll: true });
      }
      onChange(form.state);
    }
  };

  WF.ui = WF.ui || {};
  WF.ui.form = form;
})(window.WF);
