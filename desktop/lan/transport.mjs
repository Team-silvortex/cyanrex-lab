// Discovery is read-only. Closing its input asks the worker to withdraw.
// The pairing transport reuses the same pipe drain and process ownership.
import Gio from "gi://Gio";
import GLib from "gi://GLib";

const MAX_ROW_BYTES = 256 * 1024; // includes the LF, as in cyanrex-discovery/output.rs
const WORKER = Gio.File.new_for_uri(import.meta.url).get_parent()
  .resolve_relative_path("../../engine/target/debug/cyanrex-lan-worker").get_path();

export function launch(argv, handlers) {
  try {
    if (!Array.isArray(argv) || argv.length !== 25 || argv[0] !== "watch-lan"
      || argv.some(arg => typeof arg !== "string" || arg.includes("\0"))
      || ["line", "fault", "closed"].some(name => typeof handlers[name] !== "function")
      || (handlers.eof !== undefined && typeof handlers.eof !== "function"))
      throw new Error();
    const child = Gio.Subprocess.new([WORKER, ...argv], Gio.SubprocessFlags.STDIN_PIPE
      | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    return monitor(child, handlers);
  } catch {
    throw new Error("LAN worker unavailable");
  }
}

// Also used by the offline tests with a synthetic child. Never accept an
// executable path from the UI, a received row, PATH or the working directory.
export function monitor(child, {line, fault, closed, eof = () => {}},
  {maxRowBytes = MAX_ROW_BYTES, decision = null} = {}) {
  const input = child.get_stdin_pipe();
  const output = child.get_stdout_pipe();
  const reads = new Gio.Cancellable();
  const decoder = new TextDecoder("utf-8", {fatal: true});
  const row = new Uint8Array(maxRowBytes);
  let used = 0;
  let stopped = false;
  let failed = false;
  let prompt = false;
  let aborted = false;
  let exited = false;
  let drained = false;
  let finished = false;
  let status = -1;

  function finish() {
    if (!exited || !drained || finished)
      return;
    finished = true;
    closed(aborted || failed ? -1 : status);
  }

  function stop() {
    if (stopped || finished)
      return;
    stopped = true;
    try {
      input.close(null);
    } catch {
      fail();
    }
  }

  function abort() {
    if (aborted || finished)
      return;
    aborted = true;
    if (!exited)
      child.force_exit();
    reads.cancel();
    stop();
  }

  function fail() {
    if (failed || aborted || finished)
      return;
    failed = true;
    if (decision) {
      // An observation or write failure can overlap an irreversible local
      // change. Close stdin and drain the child; only its owner may force exit.
      reads.cancel();
      stop();
    } else {
      abort();
    }
    try {
      fault();
    } catch {
      // A failed observer must not prevent reclamation or expose its exception.
    }
  }

  function send(text) {
    if (!failed && !aborted && !stopped && !exited && !drained && !finished) {
      try {
        if (!prompt || !decision(text) || !(input instanceof Gio.PollableOutputStream)
            || !input.can_poll()) throw new Error();
        prompt = false;
        // Exactly one bounded line per prompt, well below Linux PIPE_BUF.
        // Never queue, replay or block the GTK thread on a stalled reader.
        const bytes = new TextEncoder().encode(text + "\n");
        if (input.write_nonblocking(bytes, null) === bytes.length) return true;
      } catch {
        // Neither the submitted decision nor the underlying error is public.
      }
      fail();
    }
    throw new Error("Pairing input unavailable");
  }

  function consume(chunk) {
    let offset = 0;
    while (!failed && !aborted && offset < chunk.length) {
      const lf = chunk.indexOf(10, offset);
      const end = lf < 0 ? chunk.length : lf;
      if (used + end - offset >= maxRowBytes)
        throw new Error("Invalid worker row");
      row.set(chunk.subarray(offset, end), used);
      used += end - offset;
      if (lf < 0)
        return;
      // Decode only a complete row. A character can span two pipe reads.
      prompt = true;
      line(decoder.decode(row.subarray(0, used)));
      used = 0;
      offset = lf + 1;
    }
  }

  function read() {
    output.read_bytes_async(4096, GLib.PRIORITY_DEFAULT, reads, (source, result) => {
      try {
        const bytes = source.read_bytes_finish(result);
        if (!failed && !aborted && bytes.get_size() > 0) {
          consume(bytes.get_data());
          if (!failed && !aborted)
            return read();
        } else if (!failed && !aborted) {
          prompt = false;
          if (used > 0)
            fail();
          else
            // Retire any live view now, independently of actual exit.
            eof();
        }
      } catch {
        fail();
      }
      try {
        output.close(null);
      } catch {
        fail();
      }
      drained = true;
      finish();
    });
  }

  // Never cancel the wait. Even after an abort we need physical exit, and
  // even after a normal exit we need the remaining bytes of the final row.
  child.wait_async(null, (process, result) => {
    process.wait_finish(result);
    exited = true;
    if (process.get_if_exited())
      status = process.get_exit_status();
    stop();
    finish();
  });
  read();
  return decision ? {send, stop, abort} : {stop, abort};
}
