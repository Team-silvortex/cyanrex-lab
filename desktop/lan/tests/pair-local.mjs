// Full GTK → private pipes → Rust management commands. No discovery or pairing sockets.
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {createWindow} from '../window.mjs';
import {languages, resolveLanguage} from '../labels.mjs';
import {launchPair} from '../pair-transport.mjs';

function check(ok, why) {
    if (!ok) throw new Error(why);
}

// The test borrows only the current process identity. It never looks up an account
// or changes groups to satisfy a worker. The real panel requires explicit arguments.
function processIdentity() {
    const [ok, bytes] = GLib.file_get_contents('/proc/self/status');
    check(ok, 'missing process identity');
    const lines = new TextDecoder().decode(bytes).split('\n');
    function ids(label) {
        const line = lines.find(s => s.startsWith(label + ':'));
        check(line, 'missing process identity field');
        return line.slice(label.length + 1).trim().split(/\s+/).filter(Boolean).map(Number);
    }
    const uid = ids('Uid'), gid = ids('Gid'), groups = ids('Groups').sort((a, b) => a - b);
    for (const values of [uid, gid])
        check(values.length === 4 && values.every(v => v > 0 && v === values[0]), 'non-root user required');
    check(new Set(groups).size === groups.length, 'requires unmodified Linux group IDs');
    return ['--uid', String(uid[0]), '--gid', String(gid[0]), '--groups', groups.join(',') || 'none'];
}

function waitFor(done, why) {
    if (done()) return;
    const loop = new GLib.MainLoop(null, false);
    const limit = GLib.get_monotonic_time() + 15000000;
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 10, () => {
        if (!done() && GLib.get_monotonic_time() < limit) return GLib.SOURCE_CONTINUE;
        loop.quit();
        return GLib.SOURCE_REMOVE;
    });
    loop.run();
    check(done(), why);
}

function click(button, name) {
    check(button?.is_visible() && button.is_sensitive(), name + ' unavailable');
    button.emit('clicked');
}

function run(identity, directory) {
    let exits = 0, unexpected = false;
    const sequence = ['identity-init', 'identity-show', 'init', 'identity-show', 'show',
        'rotate-local', 'identity-show', 'show'];
    function disallowed() {
        unexpected = true;
        throw new Error('unexpected command');
    }
    function local(args, handlers) {
        if (!sequence.length || args[0] !== sequence[0] || args[7] !== '--directory'
            || args[8] !== directory) disallowed();
        sequence.shift();
        return launchPair(args, handlers);
    }

    const ui = createWindow(identity, disallowed, 'en_US', () => { exits++; }, local);
    const keys = ui.keys;
    function complete(button, name) {
        const before = sequence.length;
        click(button, name);
        waitFor(() => !keys.controller.busy, name + ' worker did not finish');
        check(!unexpected && sequence.length === before - 1, name + ' command count');
    }
    function initialize(button, name) {
        click(button, name);
        const {allow, submit} = keys.controls;
        check(!allow.active && !submit.is_sensitive() && !keys.controller.busy, name + ' opt-in required');
        allow.active = true;
        complete(submit, name);
    }
    function reopen(pin, revision) {
        complete(keys.load, 'load identity');
        check(keys.controller.pin === pin, 'wrong reopened identity');
        complete(keys.refresh, 'read registry');
        const book = keys.controller.book;
        check(book?.local_node === pin && book.revision === revision && book.peers.length === 0,
            'wrong reopened registry');
    }

    try {
        ui.window.present();
        waitFor(() => ui.window.get_mapped(), 'window failed to open');
        click(ui.keysButton, 'keys tab');
        keys.directory.text = directory;
        click(keys.create, 'review creation');
        keys.controls.allow.active = true;
        click(keys.controls.cancel, 'cancel creation');
        check(!keys.controller.pin && !GLib.file_test(directory + '/node-identity-v1.pk8',
            GLib.FileTest.EXISTS), 'cancel must leave storage empty');
        initialize(keys.create, 'create identity');
        const first = keys.controller.pin;
        check(typeof first === 'string' && /^[0-9a-f]{64}$/.test(first), 'missing identity');
        complete(keys.load, 'read new identity');
        check(keys.controller.pin === first, 'identity changed on read');
        initialize(keys.init, 'initialize registry');
        check(keys.controller.book?.local_node === first && keys.controller.book.revision === 0,
            'missing registry initialization receipt');
        reopen(first, 0);

        click(keys.rotate, 'review rotation');
        waitFor(() => !!keys.controls?.input || !keys.controller.busy, 'rotation prompt timeout');
        const {input, submit} = keys.controls;
        check(keys.controller.busy && input && !input.text && !submit.is_sensitive(), 'typed proof required');
        input.text = first.slice(1);
        check(!submit.is_sensitive(), 'partial fingerprint accepted');
        const prompt = keys.controller.state;
        for (const lang of languages) {
            ui.language.selected = languages.indexOf(lang);
            check(keys.controller.state === prompt && !submit.is_sensitive() && submit.label === lang.pairing.rotate
                && input.text === first.slice(1) && keys.directory.text === directory, 'rotation changed with language');
            check(keys.controls.notice.label === lang.pairing.rotateNotice.replace('{count}', '0'),
                'rotation notice must keep the actual peer count');
        }
        input.text = first;
        click(submit, 'confirm rotation');
        ui.language.selected = languages.indexOf(resolveLanguage('zh_TW'));
        waitFor(() => !keys.controller.busy, 'rotation did not finish');
        const second = keys.controller.pin;
        check(keys.controller.state.phase === 'rotated' && keys.controller.book?.revision === 1
            && typeof second === 'string' && /^[0-9a-f]{64}$/.test(second) && second !== first,
            'rotation failed to publish a new identity');
        check(keys.message.label === resolveLanguage('zh_TW').pairing.rotationDone, 'wrong receipt language');
        reopen(second, 1);
    } finally {
        ui.window.close();
        waitFor(() => exits > 0, 'window did not close');
    }
    check(exits === 1 && !unexpected && !sequence.length, 'unexpected command or exit');
}

const identity = processIdentity();
Gtk.init();
const directory = GLib.dir_make_tmp('cyanrex-gtk-pair-XXXXXX');
try {
    run(identity, directory);
} finally {
    // Only the six possible fixture files, including interrupted test writes.
    for (const name of ['node-identity-v1.pk8', 'node-identity-v1-1.pk8', 'node-identity-v1.pending',
        'node-pairings-v1.bin', 'node-pairings-v1.head', 'node-pairings-v1.pending'])
        GLib.unlink(directory + '/' + name);
    check(GLib.rmdir(directory) === 0, 'fixture cleanup failed');
}
print('GTK local identity creation, registry, rotation and reopen passed');
