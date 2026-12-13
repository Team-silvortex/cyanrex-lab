// gjs -m desktop/lan/tests/pair-transport.mjs
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {launchPair, monitorPair} from '../pair-transport.mjs';

const fixture = Gio.File.new_for_uri(import.meta.url).get_parent()
    .get_child('pair-transport-peer.mjs').get_path();
const hex = 'a'.repeat(64);
function check(ok, message) { if (!ok) throw new Error(message); }
function rejected(operation) {
    try { operation(); } catch (error) {
        return ['Pairing worker unavailable', 'Pairing input unavailable'].includes(error.message);
    }
    return false;
}

// The production launcher must reject unrelated modes, missing fields, malformed
// options and extra inputs synchronously, before spawning any process.
const noop = () => {};
const common = ['--uid', '1', '--gid', '1', '--groups', 'none', '--directory', '/fixture'];
for (const args of [
    [], ['identity-init'], ['private-worker', ...common], ['--help', ...common],
    ['accept-local', ...common], ['identity-show', ...common, '--other', hex],
    ['identity-show', ...common.slice(0, -1), '/fixture\0suffix'],
    ['identity-show', ...common.slice(0, -1), '/fixture\ud800'],
    ['identity-show', ...common.slice(0, -1), '/' + '界'.repeat(1500)],
    ['init', ...common, '--unknown', hex], ['revoke', ...common, '--local-node', hex],
]) {
    check(rejected(() => launchPair(args, {line: noop, closed: noop, fault: noop})), 'launch accepted');
}
check(rejected(() => launchPair(['identity-show', ...common], {line: noop})), 'missing handlers');

function run(mode, expected, action = mode) {
    const child = Gio.Subprocess.new(['/usr/bin/gjs', '-m', fixture, mode, ...(mode === 'single' ? [action] : [])],
        Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
    const loop = new GLib.MainLoop(null, false);
    const events = [];
    let timedOut = false;
    let delayed = false;
    let checks = true;
    const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
        timedOut = true;
        handle.abort();
        loop.quit();
        return GLib.SOURCE_REMOVE;
    });
    const handle = monitorPair(child, {
        line(text) {
            events.push(text.length > 100 ? text.length : text);
            if (text === 'approval') {
                checks &&= handle.send('peer ' + hex + hex);
            } else if (text === 'unreadable') {
                throw new Error('private observer data');
            } else if (text === 'review') {
                if (action === 'round') checks &&= handle.send('approve ' + hex);
                else if (mode === 'single') checks &&= handle.send(action);
                else if (mode === 'duplicate') {
                    checks &&= handle.send('decline');
                    checks &&= rejected(() => handle.send('decline'));
                }
                else if (action === 'soft-fault') checks &&= handle.send('rotate ' + hex);
                else if (action === 'abort') { handle.abort(); handle.abort(); }
                else if (action === 'stop') {
                    handle.stop();
                    handle.stop();
                    checks &&= rejected(() => handle.send('decline'));
                } else if (action === 'broken') {
                    checks &&= rejected(() => handle.send('decline'));
                } else {
                    checks &&= rejected(() => handle.send(action));
                }
            }
        },
        eof() {
            events.push('eof');
            if (mode === 'eof-first') {
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 25, () => {
                    delayed = true;
                    handle.stop();
                    return GLib.SOURCE_REMOVE;
                });
            }
        },
        fault() { events.push('fault'); },
        closed(code) { events.push(code); loop.quit(); },
    });
    if (mode === 'before') checks &&= rejected(() => handle.send('decline'));
    loop.run();
    check(!timedOut, mode + ' timeout');
    GLib.Source.remove(timer);
    check(checks && rejected(() => handle.send('decline')), mode + ' write contract');
    check(JSON.stringify(events) === JSON.stringify(expected), mode + ' lifecycle');
    check(mode !== 'eof-first' || delayed, 'premature slot release');
    check(mode !== 'soft-fault' || (child.get_if_exited() && child.get_exit_status() === 42),
        'observer failure killed a pending write');
    if (['before', 'duplicate', 'invalid'].includes(mode))
        check(child.get_if_exited() && !child.get_exit_status(), 'unexpected input reached child');
    handle.stop();
    handle.abort();
}

run('round', ['review', 'approval', 'saved', 'eof', 0]);
run('stop', ['review', 'closing', 'eof', 0]);
run('abort', ['review', -1]);
run('broken', ['review', 'fault', -1]);
run('limit', [65535, 'eof', 0]);
run('overflow', ['fault', -1]);
run('truncated', ['fault', -1]);
run('eof-first', ['done', 'eof', 0]);
run('soft-fault', ['review', 'unreadable', 'fault', -1]);
run('before', ['fault', -1]);
run('duplicate', ['review', 'fault', -1]);
for (const valid of ['replace ' + hex + ' ' + hex, 'confirm-existing ' + hex, 'revoke ' + hex, 'decline'])
    run('single', ['review', 'done', 'eof', 0], valid);
for (const invalid of ['decline\n', 'decline\0', 'decline\r', 'approve ' + hex + '\npeer ' + hex + hex,
    'approve ' + hex.toUpperCase(), 'approve ' + hex + '0', 'approve 确认', 'revoke', 'peer ' + hex,
    'replace ' + hex, 'rotate ' + hex + ' ', 'confirm ' + hex, null, 1]) {
    run('invalid', ['review', 'fault', -1], invalid);
}
print('Pairing command transport passed');
