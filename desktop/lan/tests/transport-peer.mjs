// Synthetic child for the offline pipe tests. Never runs a discovery binary.
import GioUnix from "gi://GioUnix";
import System from "system";

const input = new GioUnix.InputStream({fd: 0, close_fd: false});
const output = new GioUnix.OutputStream({fd: 1, close_fd: true});
const send = text => output.write_all(new TextEncoder().encode(text), null);
function awaitStop() {
  if (input.read_bytes(1, null).get_size() !== 0)
    System.exit(99);
}

switch (ARGV[0]) {
case "stop":
  send("ready\n");
  awaitStop();
  send("done\n");
  break;
case "output-first":
  send("ready\n");
  output.close(null);
  awaitStop();
  break;
case "abort":
  send("ready\nlate\n");
  awaitStop();
  break;
case "invalid":
  output.write_all(new Uint8Array([0xff, 10]), null);
  awaitStop();
  break;
case "truncated":
  send("complete\npartial");
  output.close(null);
  awaitStop();
  break;
case "limit":
  send("a".repeat(4095) + "水\n" + "x".repeat(256 * 1024 - 1) + "\nend\n");
  break;
case "overflow":
  send("x".repeat(256 * 1024));
  awaitStop();
  break;
case "64":
case "74":
case "77":
  System.exit(Number(ARGV[0]));
  break;
default:
  System.exit(99);
}
