// Real controls with in-memory preferences and read-only process doubles.
import Gtk from 'gi://Gtk?version=4.0';
import {createWindow} from '../window.mjs';
import {languages} from '../labels.mjs';
import {check, click, containsText, waitFor} from './pair-gtk.mjs';

Gtk.init();
const ids = ['--uid','1000','--gid','1000','--groups','none'];
const pin = 'a'.repeat(64), other = 'b'.repeat(64), directory = '/tmp/example-identity';
const identity = {node_fingerprint:pin, algorithm:'ed25519', public_key:other, local_only:true, paired:false};
const book = {kind:'registry', local_node:pin, revision:3, local_only:true, peers:[]};
const saved = {directory, pin};

function open(initial, fail = '') {
    let value = initial, exits = 0, starts = 0, writes = 0;
    const reads = [];
    const preference = {
        read() { if (fail === 'read') throw new Error(); return value; },
        remember(dir, local) {
            writes++;
            if (fail === 'remember') throw new Error();
            value = {directory:dir, pin:local};
            return value;
        },
        forget() { writes++; if (fail === 'forget') throw new Error(); value = null; },
    };
    function launch(argv, hooks) {
        const run = {argv, ...hooks, abort() {}, finish(row, status = 0) {
            hooks.line(JSON.stringify({schema_version:1, ...row}));
            hooks.eof();
            hooks.closed(status);
        }};
        reads.push(run);
        return run;
    }
    const ui = createWindow(ids, () => { starts++; throw new Error(); }, 'en', () => { exits++; },
        launch, undefined, preference);
    ui.window.present();
    waitFor(() => ui.window.get_mapped(), 'window not mapped');
    function close(expectedReads, expectedWrites = 0) {
        ui.window.close();
        waitFor(() => exits > 0, 'window did not close');
        check(exits === 1 && !starts && reads.length === expectedReads && writes === expectedWrites,
            'unexpected discovery, worker, write or exit');
    }
    return {ui, keys:ui.keys, reads, value:() => value, close};
}

const en = languages.find(lang => lang.code === 'en').pairing;
{
    const {ui, keys, reads, value, close} = open(null);
    click(ui.keysButton);
    keys.directory.text = directory;
    check(!keys.remember.is_visible(), 'typed path cannot be remembered');
    click(keys.load);
    reads[0].finish(identity);
    check(!keys.remember.is_visible(), 'missing registry');
    click(keys.refresh);
    reads[1].finish(book);
    check(!value(), 'opening must not opt in');
    click(keys.remember);
    check(value().directory === directory && value().pin === pin, 'wrong profile');
    keys.directory.text = '/tmp/other';
    check(!keys.remember.is_visible() && keys.preferenceNote.label === en.rememberOther, 'silently switched profile');
    click(keys.forget);
    check(!value() && keys.preferenceNote.label === en.forgotten, 'forget failed');
    close(2,2);
}
{
    const {ui, keys, reads, value, close} = open(saved);
    check(!ui.keysButton.is_sensitive() && !keys.forget.is_sensitive() && !keys.directory.is_sensitive(),
        'restore must hold the keys page');
    reads[0].finish(identity);
    check(!keys.controller.pin && !keys.controller.book, 'partial restore exposed identity');
    reads[1].finish(book);
    for (const [index, lang] of languages.entries()) {
        ui.language.selected = index;
        check(keys.forget.label === lang.pairing.forget && keys.message.label === lang.pairing.restored
            && keys.message.visible && !ui.allow.active, 'translation changed restored state');
    }
    click(keys.forget);
    check(!value() && keys.controller.pin === pin && keys.controller.book.revision === 3,
        'forget must leave current identity and registry intact');
    close(2,1);
}
for (const failure of ['read','identity','changed','registry','forget','remember']) {
    const {ui, keys, reads, value, close} = open(failure === 'remember' ? null : saved, failure);
    if (failure === 'read') {
        check(!keys.directory.text && keys.preferenceNote.label === en.preferenceFailed, 'invalid preference');
        close(0);
        continue;
    }
    if (failure === 'remember') {
        click(ui.keysButton);
        keys.directory.text = directory;
        click(keys.load);
    }
    reads[0].finish({...identity, node_fingerprint:failure === 'changed' ? other : pin}, failure === 'identity' ? 74 : 0);
    if (failure === 'remember') click(keys.refresh);
    if (reads.length === 2) reads[1].finish(book, failure === 'registry' ? 74 : 0);
    if (failure === 'forget' || failure === 'remember') {
        click(keys[failure]);
        check(keys.preferenceNote.label === en.preferenceFailed && !!value() === (failure === 'forget'),
            'storage failure reported as success');
        close(2,1);
        continue;
    }
    check(keys.message.label === (failure === 'changed' ? en.restoreChanged : en.restoreFailed)
        && !keys.controller.pin && !keys.controller.book && !keys.init.visible && !keys.create.visible
        && value() === saved, 'unsafe restore fallback');
    if (failure === 'changed') {
        check(keys.preferenceNote.label === en.rememberOther && containsText(keys.page, en.savedFingerprint)
            && containsText(keys.page,pin), 'cannot compare the remembered fingerprint after rotation');
    }
    if (failure === 'identity') keys.directory.text = '/tmp/new-directory';
    click(keys.forget);
    check(keys.directory.text === (failure === 'identity' ? '/tmp/new-directory' : '')
        && !keys.message.visible && !value(), 'forget retained a failed path or cleared unrelated input');
    close(failure === 'registry' ? 2 : 1,1);
}
{
    const {keys, reads, value, close} = open(saved);
    reads[0].finish({...identity, node_fingerprint:other});
    click(keys.load);
    reads[1].finish({...identity, node_fingerprint:other});
    click(keys.refresh);
    reads[2].finish({...book, local_node:other});
    check(value() === saved && keys.preferenceNote.label === en.rememberOther && !keys.remember.visible
        && containsText(keys.page,pin) && containsText(keys.page,other), 'manual read silently rebound the pin');
    click(keys.forget);
    check(keys.controller.pin === other && keys.directory.text === directory, 'forget lost verified directory');
    click(keys.remember);
    check(value().pin === other, 'explicit rebind failed');
    close(3,2);
}
{
    const {ui, reads} = open(saved);
    reads[0].line(JSON.stringify({schema_version:1, ...identity}));
    reads[0].eof();
    ui.window.close();
    reads[0].closed(0);
    waitFor(() => !ui.window.get_mapped(), 'close interrupted by restore');
    check(reads.length === 1, 'close chained a registry read');
}
print('GTK remembered directory, safe restore, failure and forget passed');
