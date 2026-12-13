// Disposable preferences only. No keys, native workers, display or real user configuration.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {identityPreference} from '../identity-preference.mjs';

const root = GLib.dir_make_tmp('cyanrex-directory-XXXXXX');
const parent = root + '/config';
const app = parent + '/cyanrex-lab';
const file = app + '/lan-identity-v1.json';
const target = root + '/sentinel';
const dir = '/home/测试/Node 1';
const pin = 'a'.repeat(64);
const other = 'b'.repeat(64);
const saved = JSON.stringify({directory:dir, pin}) + '\n';
const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);
const mode = path => Gio.File.new_for_path(path).query_info('unix::mode', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
    null).get_attribute_uint32('unix::mode') & 0o7777;
const text = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);
function check(ok, why) { if (!ok) throw new Error(why); }
function reject(action) {
    try { action(); } catch (error) {
        check(!error.message.includes(root) && !error.message.includes(dir), 'preference error disclosed path');
        return;
    }
    throw new Error('expected rejection');
}

try {
    const store = identityPreference(parent);
    check(store.read() === null && !exists(parent), 'no filesystem write on first open');
    for (const [path, value] of [['relative',pin], ['/tmp/../node',pin], ['/tmp//node', pin],
        ['/tmp/node\n',pin], [dir, pin.toUpperCase()], [dir, null]]) reject(() => store.remember(path,value));
    check(!exists(parent), 'invalid settings created a directory');
    store.remember(dir,pin);
    check(mode(app) === 0o700 && mode(file) === 0o600, 'private modes');
    check(text(file) === saved, 'unexpected saved data');
    const second = identityPreference(parent);
    const profile = second.read();
    check(profile.directory === dir && profile.pin === pin, 'fresh reader mismatch');
    reject(() => second.remember(dir,other));
    check(text(file) === saved, 'overwrote existing choice');
    store.forget();
    check(!exists(file), 'forget failed');
    store.remember(dir,other);
    reject(() => second.forget());
    check(store.read().pin === other, 'stale window forgot new profile');
    store.forget();
    for (const malformed of ['', '{', saved.replace(pin,'bad'), saved.replace(dir,'../node'), saved.trimEnd() + 'extra',
        saved.replace('{','{"pin":"' + pin + '",'), saved.replace('{','{"extra":true,'), 'x'.repeat(13000)]) {
        GLib.file_set_contents(file,malformed);
        GLib.chmod(file,0o600);
        reject(() => store.read());
        check(text(file) === malformed, 'silently repaired invalid preference');
        store.forget();
    }
    GLib.file_set_contents(target, saved);
    GLib.chmod(target,0o600);
    Gio.File.new_for_path(file).make_symbolic_link(target,null);
    reject(() => store.read());
    reject(() => store.forget());
    reject(() => store.remember(dir,pin));
    check(text(target) === saved && GLib.file_test(file, GLib.FileTest.IS_SYMLINK), 'touched link or target');
    GLib.unlink(file);
    store.remember(dir,pin);
    GLib.chmod(file,0o644);
    reject(() => store.read());
    reject(() => store.forget());
    GLib.chmod(file,0o600);
    GLib.chmod(app,0o755);
    reject(() => store.read());
    GLib.chmod(app,0o700);
    Gio.File.new_for_path(root + '/alias').make_symbolic_link(parent,null);
    reject(() => identityPreference(root + '/alias').read());
    check(text(file) === saved, 'modified protected profile');
} finally {
    for (const path of [root + '/alias',file,target]) GLib.unlink(path);
    for (const path of [app,parent,root]) if (exists(path)) check(GLib.rmdir(path) === 0,'cleanup directory');
}
print('Private directory preference round trip and refusal checks passed');
