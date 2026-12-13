// Build cyanrex-node and cyanrex-pair first. Uses only a new disposable Linux
// identity directory. No LAN, listener, peer connection, or application state.
import GLib from 'gi://GLib';
import {launchPair} from '../pair-transport.mjs';
import {parsePairLine} from '../pair-codec.mjs';

function check(ok, reason) { if (!ok) throw new Error(reason); }
const status = new TextDecoder().decode(GLib.file_get_contents('/proc/self/status')[1]);
const field = name => status.split('\n').find(line => line.startsWith(name + ':'))
    .split(':')[1].trim().split(/\s+/);
const groups = field('Groups').join(',') || 'none';
const directory = GLib.dir_make_tmp('cyanrex-pair-gjs-XXXXXX');
const common = ['--uid', field('Uid')[0], '--gid', field('Gid')[0], '--groups', groups, '--directory', directory];

function invoke(mode, extra = [], decision = null, expected = 0) {
    const loop = new GLib.MainLoop(null, false);
    const rows = [];
    let drained = false;
    let failed = false;
    let status;
    const handle = launchPair([mode, ...common, ...extra], {
        line(text) {
            const row = parsePairLine(text);
            rows.push(row);
            if (decision && rows.length === 1) {
                check(row.kind === 'confirm_rotation' && row.local_node === extra[1] && row.revision === 0,
                    'expected rotation confirmation');
                handle.send(decision);
            }
        },
        eof() { drained = true; },
        fault() { failed = true; },
        closed(code) { status = code; loop.quit(); },
    });
    const timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
        failed = true;
        handle.abort();
        return GLib.SOURCE_REMOVE;
    });
    loop.run();
    check(!failed && drained && status === expected, mode + ' unexpected exit ' + status);
    GLib.Source.remove(timeout);
    check(rows.length === (expected ? 0 : decision ? 2 : 1), mode + ' incorrect row count');
    return rows.at(-1);
}

try {
    const pin = invoke('identity-init').node_fingerprint;
    check(/^[0-9a-f]{64}$/.test(pin) && invoke('identity-show').node_fingerprint === pin, 'identity mismatch');
    const select = ['--local-node', pin];
    check(invoke('init', select).revision === 0, 'initial revision');
    invoke('init', select, null, 74);
    const rotate = [...select, '--revision', '0'];
    check(invoke('rotate-local', rotate, 'decline').kind === 'declined', 'decline receipt');
    check(invoke('show', select).revision === 0, 'decline must not write');
    const changed = invoke('rotate-local', rotate, 'rotate ' + pin);
    check(changed.local_node !== pin && changed.revision === 1, 'rotation receipt');
    invoke('show', select, null, 74);
    check(invoke('identity-show').node_fingerprint === changed.local_node, 'new identity mismatch');
    check(invoke('show', ['--local-node', changed.local_node]).revision === 1, 'reopen after rotation');
} finally {
    for (const name of ['node-identity-v1.pk8', 'node-identity-v1-1.pk8', 'node-pairings-v1.bin',
        'node-pairings-v1.head', 'node-identity-v1.pending', 'node-pairings-v1.pending'])
        GLib.unlink(directory + '/' + name);
    check(GLib.rmdir(directory) === 0, 'disposable fixture cleanup failed');
}
print('Pairing transport with real local-only identity and registry passed');
