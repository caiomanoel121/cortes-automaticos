// Dono do projeto aberto no editor: seleção, histórico único e gravação automática.
(function (factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.cortesStoreFactory = api;
})(function () {
  const KEYS = ['start','end','selected','discardReason','manualBounds','pieces','ownPauses','transition','markers','captionPos','captionEdits','captionTimes',
    'captionStyle','captionLook','burnCaptions','tracks','customCaptions','square','layout','format','faceTrack','effects','title','titleEdited','description','discarded'];
  // Valor que o servidor entende como "sem este ajuste".
  const empty = project => ({manualBounds:false,pieces:null,ownPauses:false,transition:null,markers:[],captionPos:null,captionEdits:[],captionTimes:[],
    captionStyle:'clean',captionLook:null,burnCaptions:!!project.burnSubtitles,tracks:[],customCaptions:null,square:false,layout:null,
    format:project.horizontal ? 'horizontal' : 'vertical',faceTrack:null,effects:null,discarded:false});
  // Lista vazia de legendas próprias quer dizer "sem legenda"; sem lista, vale a automática.
  const blank = (value,key) => value == null || value === false || key !== 'customCaptions' && Array.isArray(value) && !value.length;

  function clipState(clip) {
    const state = {};
    for (const key of KEYS) if (!blank(clip[key],key) || key === 'selected' || key === 'burnCaptions' && clip[key] === false) state[key] = clip[key];
    return JSON.stringify(state);
  }
  const capture = project => ({clips:project.clips.map(clip => [clip.id,clipState(clip)]),
    globalTracks:JSON.stringify(project.globalTracks || []),skipPauses:!!project.skipPauses});
  const same = (a,b) => a.globalTracks === b.globalTracks && a.skipPauses === b.skipPauses && a.clips.length === b.clips.length &&
    a.clips.every(([id,state],i) => id === b.clips[i][0] && state === b.clips[i][1]);

  function apply(project,state) {
    const saved = new Map(state.clips), defaults = empty(project);
    for (const clip of project.clips) {
      const next = saved.get(clip.id);
      if (next === undefined || next === clipState(clip)) continue;
      const fields = JSON.parse(next), title = clip.title;
      for (const key of KEYS) {
        if (Object.hasOwn(fields,key)) clip[key] = fields[key];
        else if (clip[key] === undefined || blank(clip[key],key) && key !== 'burnCaptions') continue;
        else if (Object.hasOwn(defaults,key)) clip[key] = structuredClone(defaults[key]);
        else delete clip[key];
      }
      // Sem a marca, o servidor manteria o título que acabou de ser desfeito.
      if (clip.title !== title) clip.titleEdited = true;
    }
    project.globalTracks = JSON.parse(state.globalTracks);
    project.skipPauses = state.skipPauses;
  }

  function payload(project) {
    return {id:project.id,skipPauses:project.skipPauses,globalTracks:project.globalTracks,clips:project.clips.map(clip => {
      const result = {id:clip.id,start:clip.start,end:clip.end,selected:clip.selected,discardReason:clip.discardReason};
      if (clip.exported) return result;
      for (const key of KEYS) if (!(key in result)) result[key] = clip[key];
      // Ausente quer dizer "não mudou": para limpar, vai null.
      for (const key of ['pieces','transition']) result[key] ??= null;
      if (!clip.titleEdited) result.title = undefined;
      return result;
    })};
  }

  function createStore({save,structural,delay = 1250,retry = 5000,limit = 80,
    setTimer = (fn,ms) => setTimeout(fn,ms),clearTimer = id => clearTimeout(id),now = () => Date.now()}) {
    let project = null, base = null, sent = null, past = [], future = [], pending = null, timer = null, saving = null;
    let dragging = null, saveState = 'saved', selection = {kind:'clip',ids:[]}, scope = 'clip', busy = false;
    const listeners = new Set();
    const emit = (type,detail) => { for (const fn of listeners) fn(type,detail); };
    const setSave = value => { if (value !== saveState) { saveState = value; emit('save'); } };

    function carry(next,before,after) {
      const old = new Map(before.clips), mine = new Map(after.clips), state = capture(next);
      let changed = false;
      state.clips = state.clips.map(([id,text]) => {
        if (!old.has(id) || !mine.has(id) || old.get(id) === mine.get(id) || next.clips.find(clip => clip.id === id).exported) return [id,text];
        const from = JSON.parse(old.get(id)), to = JSON.parse(mine.get(id)), fields = JSON.parse(text);
        for (const key of KEYS) if (JSON.stringify(from[key]) !== JSON.stringify(to[key])) {
          if (Object.hasOwn(to,key)) fields[key] = to[key]; else delete fields[key];
          changed = true;
        }
        const ordered = {};
        for (const key of KEYS) if (Object.hasOwn(fields,key)) ordered[key] = fields[key];
        return [id,JSON.stringify(ordered)];
      });
      for (const key of ['globalTracks','skipPauses']) if (before[key] !== after[key]) { state[key] = after[key]; changed = true; }
      if (changed) apply(next,state);
      return changed;
    }
    function schedule(ms = delay) {
      clearTimer(timer);
      timer = setTimer(() => flush().catch(() => {}),ms);
    }
    function queue() {
      pending = project;
      if (saveState !== 'error') setSave('saving');
      schedule();
    }
    function flush() {
      clearTimer(timer);
      if (saving) return saving;
      if (!pending) return Promise.resolve();
      saving = (async () => {
        let refused = false;
        while (pending && !refused) {
          const current = pending;
          pending = null;
          // No meio de um arraste, grava o que valia antes dele.
          let view = current;
          if (dragging && current === project) { view = structuredClone(current); apply(view,base); }
          const state = capture(view);
          try { refused = await save(payload(view),current) === false; }
          catch (error) {
            // Um projeto que já foi fechado não volta para a fila do que está aberto.
            if (current === project && !pending) pending = current;
            setSave('error');
            emit('error',error);
            throw error;
          }
          if (!refused && current === project) sent = state;
          // A processing job blocks saving. The edit waits instead of counting as saved.
          if (refused && current === project && !pending) pending = current;
        }
        setSave(pending ? 'saving' : 'saved');
      })().finally(() => {
        saving = null;
        if (pending) schedule(retry);
      });
      return saving;
    }

    function push(entry) {
      past.push(entry);
      if (past.length > limit) past.shift();
      future = [];
    }
    function commit(label = 'Editar',{group} = {}) {
      if (!project || dragging) return false;
      const after = capture(project);
      if (same(base,after)) return false;
      const last = past.at(-1), time = now();
      if (group && last?.group === group && !future.length && time-last.time < 750) Object.assign(last,{after,time});
      else push({label,group,time,before:base,after});
      base = after;
      queue();
      emit('change');
      return true;
    }
    function guard() {
      const after = capture(project), old = new Map(base.clips);
      if (project.clips.some((clip,i) => clip.exported && after.clips[i][1] !== old.get(clip.id))) {
        apply(project,base);
        throw new Error('Abra uma cópia para editar este corte.');
      }
    }
    function edit(label,change,options) {
      let named;
      commit();
      try { named = change(project); }
      catch (error) { apply(project,base); throw error; }
      guard();
      return commit(typeof named === 'string' ? named : label,options);
    }

    async function step(from,to,side) {
      commit();
      if (!project || busy || dragging || !from.length) return false;
      const entry = from.at(-1), target = entry[side];
      if (entry.cuts) {
        busy = true;
        try {
          await flush();
          const id = project.id, result = await structural('restore-cuts',{state:entry.cuts[side]});
          if (project?.id !== id) return false;
          project = result.draft;
        } finally { busy = false; }
      }
      from.pop();
      to.push(entry);
      apply(project,target);
      base = capture(project);
      queue();
      const other = new Map((side === 'before' ? entry.after : entry.before).clips);
      emit('restore',{entry,clipIds:target.clips.filter(([id,state]) => other.get(id) !== state).map(([id]) => id),replaced:!!entry.cuts});
      return true;
    }

    return {
      open(next) {
        const arrived = capture(next);
        // O que foi editado durante uma busca ou exportação ainda não foi gravado: passa para a versão que chegou.
        const kept = project?.id === next.id && pending === project && sent ? carry(next,sent,capture(project)) : false;
        const fresh = capture(next);
        const keep = project?.id === next.id && same(base,fresh);
        if (project && project.id !== next.id && pending) flush().catch(() => {});
        else if (pending) pending = null;
        project = next;
        base = fresh;
        sent = arrived;
        dragging = null;
        if (!keep) { past = []; future = []; selection = {kind:'clip',ids:[]}; scope = 'clip'; }
        emit('open');
        if (kept) queue();
      },
      close() { project = base = dragging = null; past = []; future = []; emit('open'); },
      commit,edit,flush,queue,
      // Estes campos passam a valer como estão agora em todo o histórico deste corte.
      forget(clipId,keys) {
        const live = project?.clips.find(clip => clip.id === clipId);
        if (!live) return;
        const now = JSON.parse(clipState(live));
        for (const state of new Set([base,...[...past,...future].flatMap(entry => [entry.before,entry.after])]))
          state.clips = state.clips.map(([id,text]) => {
            if (id !== clipId) return [id,text];
            const fields = JSON.parse(text), next = {};
            for (const key of KEYS) { const from = keys.includes(key) ? now : fields; if (Object.hasOwn(from,key)) next[key] = from[key]; }
            return [id,JSON.stringify(next)];
          });
      },
      begin(label) { commit(); dragging = {label}; },
      preview(change) { if (!dragging) return; apply(project,base); change(project); emit('preview'); },
      end() { if (!dragging) return false; const {label} = dragging; dragging = null; guard(); return commit(label); },
      cancel() { if (!dragging) return; dragging = null; apply(project,base); emit('restore',{}); },
      async structural(action,fields,label = 'Mudar cortes') {
        commit();
        if (busy) throw new Error('Aguarde a mudança anterior terminar.');
        busy = true;
        try {
          await flush();
          const before = base, id = project.id;
          const result = await structural(action,fields);
          if (project?.id !== id || !result.draft) return result;
          project = result.draft;
          base = sent = capture(project);
          if (result.cutState) push({label,time:now(),before,after:base,cuts:result.cutState});
          emit('change');
          return result;
        } finally { busy = false; }
      },
      undo:() => step(past,future,'before'),
      redo:() => step(future,past,'after'),
      select(next) { selection = next; emit('select'); },
      setScope(next) { scope = next; selection = {kind:'clip',ids:[]}; emit('select'); },
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      get project() { return project; }, get selection() { return selection; }, get scope() { return scope; },
      get saveState() { return saveState; }, get canUndo() { return past.length > 0; }, get canRedo() { return future.length > 0; },
      get undoLabel() { return past.at(-1)?.label; }, get redoLabel() { return future.at(-1)?.label; },
      get pending() { return !!pending || !!saving; }, get busy() { return busy; }
    };
  }
  return {createStore,capture,apply,payload,KEYS};
});
