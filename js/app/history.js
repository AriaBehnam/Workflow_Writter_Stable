/* Undo / redo for every change: edits, New, Paste and opening from the Library.
   Snapshots of the editor state; quick typing within a short pause counts as one step.
   Folding action cards is not a change (not recorded). */
(function (WF) {
  "use strict";
  const MAX = 200;
  const MERGE_MS = 700;

  let stack = [];
  let index = -1;
  let lastAt = 0;
  let applying = false;
  let onApply = null; // (state) => void
  let onUpdate = () => {};

  // "collapsed" only folds a card; it is not part of the workflow
  const snapshot = (state) => JSON.stringify(state, (k, v) => (k === "collapsed" ? undefined : v));

  /** Call after every change. separate: start a new step even within the merge pause. */
  function record(state, separate) {
    if (applying || !state) return;
    const snap = snapshot(state);
    if (snap === stack[index]) return;
    const now = Date.now();
    const merge = !separate && index > 0 && index === stack.length - 1 && now - lastAt < MERGE_MS;
    if (merge) stack[index] = snap;
    else {
      stack = stack.slice(0, index + 1);
      stack.push(snap);
      if (stack.length > MAX) stack.shift();
      index = stack.length - 1;
    }
    lastAt = separate ? 0 : now;
    onUpdate();
  }

  function apply(snap, current) {
    const state = JSON.parse(snap);
    // keep cards folded / unfolded as they are now
    const folded = new Map(((current && current.actions) || []).map((a) => [a.uid, a.collapsed]));
    (state.actions || []).forEach((a) => (a.collapsed = !!folded.get(a.uid)));
    applying = true;
    try {
      onApply(state);
    } finally {
      applying = false;
    }
    lastAt = 0;
    onUpdate();
  }

  function undo(current) {
    if (index <= 0) return false;
    index--;
    apply(stack[index], current);
    return true;
  }

  function redo(current) {
    if (index >= stack.length - 1) return false;
    index++;
    apply(stack[index], current);
    return true;
  }

  function setup(options) {
    onApply = options.apply;
    onUpdate = options.update || onUpdate;
  }

  WF.app = WF.app || {};
  WF.app.history = {
    setup,
    record,
    undo,
    redo,
    canUndo: () => index > 0,
    canRedo: () => index < stack.length - 1,
    snapshot
  };
})(window.WF);
