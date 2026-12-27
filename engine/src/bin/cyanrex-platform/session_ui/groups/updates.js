// A timer only exists for a visible, unlocked room with no foreground action.
// Even an aborted read keeps its slot until settlement. No writes on this path.
export function discussionUpdates({
  current, read, append, failed, document=globalThis.document, start=setTimeout, cancel=clearTimeout,
}) {
  let next, pending, paused=true, closed=false;
  const enabled=()=>!closed && !paused && !document.hidden && current();
  function schedule(delay) {
    if (enabled() && !pending && !next) next=start(tick,delay);
  }
  function stop() {
    if (next) cancel(next);
    next=null;
    pending?.abort();
  }
  async function tick() {
    next=null;
    const room=enabled();
    if (!room || pending) return;
    pending=new AbortController();
    const signal=pending.signal;
    const live=()=>!signal.aborted && enabled()===room;
    try {
      const delta=await read(room,signal);
      if (live()) append(delta);
    } catch (error) {
      if (live()) {
        paused=true;
        failed(error);
      }
    } finally {
      pending=null;
      schedule(8000);
    }
  }
  function visibility() {
    if (document.hidden) stop();
    else schedule(0);
  }
  document.addEventListener("visibilitychange",visibility);
  return Object.freeze({
    schedule() { paused=false; schedule(8000); },
    pause() { paused=true; stop(); },
    close() { closed=true; stop(); document.removeEventListener("visibilitychange",visibility); },
  });
}

// Timers can pause during suspend. Check both clocks before renewing on the
// first gesture, and again when an asynchronous result returns to this unlock.
export function unlockedPage(lock,{
  scope=globalThis.window, wall=()=>Date.now(), ticks=()=>performance.now(), start=setTimeout, cancel=clearTimeout,
}={}) {
  const limit=15*60_000;
  const gestures=["pointerdown","keydown","input","click","submit"];
  let lastWall=wall(), lastTick=ticks(), timer, closed=false;
  function close() {
    if (closed) return;
    closed=true;
    cancel(timer);
    for (const type of gestures) scope.removeEventListener(type,gesture,true);
    scope.removeEventListener("focus",active);
    scope.removeEventListener("pageshow",active);
    scope.document.removeEventListener("visibilitychange",active);
  }
  function remaining() {
    return limit-Math.max(wall()-lastWall,ticks()-lastTick);
  }
  function active() {
    if (closed) return false;
    if (remaining()>0) return true;
    close();
    lock();
    return false;
  }
  function gesture(event) {
    if (!active()) {
      if (event.cancelable) event.preventDefault();
      event.stopImmediatePropagation();
    } else if (event.isTrusted) {
      lastWall=wall();
      lastTick=ticks();
    }
  }
  function schedule() {
    if (active()) timer=start(schedule,Math.max(1,Math.ceil(remaining())));
  }
  for (const type of gestures) scope.addEventListener(type,gesture,true);
  scope.addEventListener("focus",active);
  scope.addEventListener("pageshow",active);
  scope.document.addEventListener("visibilitychange",active);
  schedule();
  return Object.freeze({active,close});
}

// One cache per unlocked identity. No file, other member's content or browser storage.
// A draft never acquires a new audience or sender without an explicit check.
export function composeCache() {
  const byGroup=new Map();
  return Object.freeze({
    remember(room,draft) {
      if (!room) return;
      const {group,me,audience}=room;
      const {composer,speaker,review,hold}=draft;
      if (composer) byGroup.set(group,{me,audience,composer,speaker,review,hold});
      else byGroup.delete(group);
    },
    take(room) {
      const saved=byGroup.get(room.group);
      byGroup.delete(room.group);
      if (!saved || saved.me!==room.me) return {};
      const {composer,review,speaker=""}=saved;
      const lost=!!speaker && !room.mandates.some(g=>g.to===room.me && g.mandate===speaker);
      return {composer,...(saved.hold?{hold:saved.hold}:{}),speaker:lost?"":speaker,review:!!review || lost || saved.audience!==room.audience};
    },
    settle(operation,committed) {
      for (const [key,draft] of byGroup) {
        if (draft.hold!==operation) continue;
        if (committed) byGroup.delete(key);
        else { delete draft.hold; draft.review=true; }
      }
    },
    prune(groups) {
      for (const [key,entry] of byGroup) {
        if (!groups.some(g=>g.group===key && g.term===entry.me)) byGroup.delete(key);
      }
    },
    clear() { byGroup.clear(); },
  });
}
