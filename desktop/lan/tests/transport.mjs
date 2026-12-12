// gjs -m desktop/lan/tests/transport.mjs
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import {monitor} from "../transport.mjs";

const peer = Gio.File.new_for_uri(import.meta.url).get_parent()
  .get_child("transport-peer.mjs").get_path();

function check(ok, message) {
  if (!ok)
    throw new Error(message);
}

function run(mode, expected, exitCode, faults, action = mode) {
  const child = Gio.Subprocess.new(["/usr/bin/gjs", "-m", peer, mode],
    Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
  const loop = new GLib.MainLoop(null, false);
  const rows = [];
  const events = [];
  let timedOut = false;
  let released = false;
  let delayed = 0;
  const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
    timedOut = true;
    child.force_exit();
    loop.quit();
    return GLib.SOURCE_REMOVE;
  });
  const handle = monitor(child, {
    line(text) {
      rows.push(text);
      if (text !== "ready")
        return;
      if (action === "stop") {
        handle.stop();
        handle.stop();
      } else if (action === "abort") {
        handle.abort();
        handle.abort();
      } else if (action === "throw") {
        throw new Error("synthetic private message");
      }
    },
    eof() {
      events.push("eof");
      if (action === "output-first") {
        delayed = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
          delayed = 0;
          released = true;
          handle.stop();
          return GLib.SOURCE_REMOVE;
        });
      }
    },
    fault() {
      events.push("fault");
    },
    closed(code) {
      events.push(code);
      loop.quit();
    },
  });
  loop.run();
  if (delayed)
    GLib.Source.remove(delayed);
  check(!timedOut, mode + ": child not reaped in time");
  GLib.Source.remove(timer);
  handle.abort();
  handle.stop();
  check(JSON.stringify(rows) === JSON.stringify(expected), mode + ": incorrect rows");
  const sequence = faults ? ["fault", exitCode] : exitCode === -1 ? [-1] : ["eof", exitCode];
  check(JSON.stringify(events) === JSON.stringify(sequence),
    mode + ": incorrect lifecycle");
  check(mode !== "output-first" || released, mode + ": stdout closed before exit");
  print("ok " + mode + (action === mode ? "" : " " + action));
}

run("stop", ["ready", "done"], 0, false);
run("output-first", ["ready"], 0, false);
run("abort", ["ready"], -1, false);
run("abort", ["ready"], -1, true, "throw");
run("invalid", [], -1, true);
run("truncated", ["complete"], -1, true);
run("limit", ["a".repeat(4095) + "水", "x".repeat(256 * 1024 - 1), "end"], 0, false);
run("overflow", [], -1, true);
for (const code of [64, 74, 77])
  run(String(code), [], code, false);
