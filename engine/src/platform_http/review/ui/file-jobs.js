// One file operation per panel. Dismissal detaches the view immediately. The
// operation keeps its slot until its promise, including cleanup, has settled.
// Report only known local filesystem causes. Never echo provider details,
// paths, exception text or transport errors into the conversation.
const storageFailures = new Map([
  ["QuotaExceededError","storageLimit"],
  ["NotAllowedError","folderDenied"],
  ["NoModificationAllowedError","busyFile"],
  ["NotFoundError","folderGone"],
]);

function failure(error, { name, direct, keep, phase, controller }) {
  const code = error?.message;
  const storage = (name === "pick" || direct) && storageFailures.get(error?.name);
  if (name === "pick" && (storage || ["badName", "occupied"].includes(code))) {
    return { mode: "picker", code: storage || code, keep };
  }
  if (code === "denied" || code === "conflict" || name === "write" || name === "loading") {
    const notice = code === "unknownBlock" ? code : name === "write" || code === "conflict" ? "uncertain"
      : code === "denied" ? "denied" : "failed";
    return { mode: "clear", code: notice, keep };
  }
  const idle = notice => ({ mode: "idle", code: notice, keep });
  if (phase === "readback") return idle("checkSavedFailed");
  if (code === "unconfirmed") return idle(code);
  if (controller.signal.aborted || error?.name === "AbortError") return idle("stopped");
  // A file at the reserved folder name means no progress directory was opened.
  if (direct && keep && code === "partsOccupied") return { ...idle(code), keep: false };
  if (storage) return idle(storage);
  if (["needsPicker", "occupied", "mismatch", "portable", "wrongProgress", "badName"].includes(code)) return idle(code);
  return idle(name === "import" ? "invalid" : "failed");
}

export function fileJobs({ live, started, progress, failed, released }) {
  let current;
  function cancel() {
    if (!current || current.phase === "closing" || current.controller.signal.aborted) return false;
    current.controller.abort();
    return true;
  }

  async function start(session, name, execute) {
    if (!session || current || !live(session)) return;
    const job = { name, controller: new AbortController(), phase: "running", direct: false, keep: false };
    const { signal } = job.controller;
    current = job;
    try {
      started(name);
      const finish = await execute(signal, {
        // Retain flags for error classification without retaining any file handles.
        destination(place) {
          job.direct = !!place.target;
          job.keep = !!place.keep;
        },
        progress(bytes) {
          if (current === job && !signal.aborted && live(session)) progress(session, bytes);
        },
        // Nothing can roll back a completed close. A stop during a subsequent
        // readback interrupts verification only, even if the provider rejects.
        beginClose() {
          signal.throwIfAborted();
          if (current !== job || !live(session)) throw Error("unconfirmed");
          job.phase = "closing";
        },
        beginReadback() {
          if (current !== job || job.phase !== "closing" || !live(session)) throw Error("unconfirmed");
          job.phase = "readback";
        },
      });
      if (job.phase !== "closing") signal.throwIfAborted();
      if (live(session)) finish();
    } catch (error) {
      if (live(session)) failed(session, failure(error, job));
    } finally {
      current = undefined;
      released();
    }
  }

  return Object.freeze({ start, cancel, get active() { return !!current; } });
}
