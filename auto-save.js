((root, make) => {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.cortesAutoSave = make();
})(globalThis, () => {
  'use strict';
  function createAutoSave({save, delay = 400, onState, setTimer = setTimeout, clearTimer = clearTimeout}) {
    let pending = false, timer, running = null;
    async function drain() {
      while (pending) {
        pending = false;
        onState('saving');
        try { await save(); }
        catch (error) {
          pending = true;
          onState('error', error);
          throw error;
        }
      }
      onState('saved');
    }
    function flush() {
      clearTimer(timer);
      if (!running) {
        if (!pending) return Promise.resolve();
        running = drain().finally(() => { running = null; });
      }
      return running;
    }
    function schedule() {
      pending = true;
      clearTimer(timer);
      timer = setTimer(() => flush().catch(() => {}), delay);
    }
    return {schedule, flush};
  }
  return {createAutoSave};
});
