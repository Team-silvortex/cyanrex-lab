// Exercise the production launch path and process check. The UID deliberately
// differs from the caller, the F0 data is invalid and no interface is selected.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {launch} from '../transport.mjs';

const wrong = Gio.Credentials.new().get_unix_user() === 1 ? '2' : '1';
const args = [
    'watch-lan', '--uid', wrong, '--gid', '1', '--groups', 'none',
    '--interface', 'no-such-lan', '--address', '10.23.0.1', '--timeout-ms', '2000',
    '--instance', 'desk', '--host', 'desk-host', '--port', '4433', '--ttl', '60',
    '--advertisement', '{}', '--duration-seconds', '60',
];
const loop = new GLib.MainLoop(null, false);
const events = [];
const run = launch(args, {
    line() { events.push('unexpected row'); },
    fault() { events.push('transport failure'); },
    eof() { events.push('eof'); },
    closed(code) { events.push(code); loop.quit(); },
});
const timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
    events.push('timeout');
    run.abort();
    return GLib.SOURCE_REMOVE;
});
loop.run();
if (events.join(',') !== 'eof,77') throw new Error('Worker did not reject the mismatched identity cleanly');
GLib.source_remove(timeout);
print('GTK transport and Rust process identity rejection passed');
