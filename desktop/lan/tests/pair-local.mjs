// Full GTK → private pipes → Rust management commands. No discovery or pairing sockets.
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import {createWindow} from '../window.mjs';
import {languages, resolveLanguage} from '../labels.mjs';
import {launchPair} from '../pair-transport.mjs';
import {check, click, processIdentity, waitFor} from './pair-gtk.mjs';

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
        click(ui.keysButton, 'return before registry initialization');
        ui.network.text = 'enp3s0';
        ui.instance.text = 'studio';
        ui.host.text = 'studio-one';
        ui.authorityId.text = '8b075b0b-8118-4c37-9224-337ba22f40c6';
        ui.endpoint.text = '10.23.0.1:4433';
        click(ui.review, 'preview first identity');
        check(ui.fingerprint.is_visible() && ui.fingerprint.label === first, 'preview needs only the public pin');
        ui.allow.active = true;
        click(ui.keysButton, 'leave preview for registry setup');
        check(!ui.allow.active, 'approval retained on navigation');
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
        click(ui.keysButton, 'return after rotation');
        click(ui.review, 'preview rotated identity');
        check(ui.fingerprint.is_visible() && ui.fingerprint.label === second && !ui.allow.active,
            'fresh preview must use the rotated public pin without approval');
        click(ui.keysButton, 'return to registry');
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
