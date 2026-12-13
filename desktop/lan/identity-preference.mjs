// A single opt-in desktop preference. Nothing in this module opens an identity
// directory or stores key material, peers, credentials or review decisions.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {validLocalPath, validProfile} from './pair-panel.mjs';

const attributes = 'standard::type,standard::size,unix::uid,unix::mode,unix::nlink,id::file,etag::value';
const limit = 12 * 1024;
function requireValue(ok) {
    if (!ok) throw new Error('Invalid local preference');
}
function metadata(file) {
    try {
        return file.query_info(attributes, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    } catch (error) {
        if (error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) return null;
        throw error;
    }
}
function checked(action) {
    try { return action(); }
    catch { throw new Error('Local preference unavailable'); }
}
function encode({directory, pin}) {
    requireValue(validProfile(directory, pin));
    return new TextEncoder().encode(JSON.stringify({directory, pin}) + '\n');
}

export function identityPreference(configRoot = GLib.get_user_config_dir()) {
    let observed = null;
    function locate(create = false) {
        const uid = Gio.Credentials.new().get_unix_user();
        requireValue(uid > 0 && validLocalPath(configRoot));
        let parent = Gio.File.new_for_path('/');
        const parts = [...configRoot.slice(1).split('/'), 'cyanrex-lab'];
        for (const [index, part] of parts.entries()) {
            parent = parent.get_child(part);
            let info = metadata(parent);
            const local = index >= parts.length - 2;
            if (!info) {
                if (!create) return null;
                requireValue(local && GLib.mkdir(parent.get_path(), 0o700) === 0);
                info = metadata(parent);
            }
            requireValue(info.get_file_type() === Gio.FileType.DIRECTORY);
            const mode = info.get_attribute_uint32('unix::mode');
            const owner = info.get_attribute_uint32('unix::uid');
            requireValue(owner === uid || (!local && owner === 0));
            requireValue(!(mode & 0o022) || (owner === 0 && (mode & 0o1000)));
            if (index === parts.length - 1) requireValue((mode & 0o7777) === 0o700);
        }
        const file = parent.get_child('lan-identity-v1.json');
        const info = metadata(file);
        if (!info) return {file, token:null};
        requireValue(info.get_file_type() === Gio.FileType.REGULAR && info.get_attribute_uint32('unix::uid') === uid
            && (info.get_attribute_uint32('unix::mode') & 0o7777) === 0o600 && info.get_attribute_uint32('unix::nlink') === 1);
        return {file, token:token(info), size:info.get_size()};
    }
    function token(info) {
        const id = info.get_attribute_string('id::file'), etag = info.get_etag();
        requireValue(id && etag);
        return id + '/' + etag;
    }
    function read() {
        observed = null;
        const state = locate();
        if (!state?.token) return null;
        // A malformed but privately owned file may be forgotten explicitly.
        observed = state.token;
        requireValue(state.size > 0 && state.size <= limit);
        const input = state.file.read(null);
        try {
            requireValue(token(input.query_info(attributes, null)) === observed);
            const bytes = input.read_bytes(limit + 1, null).get_data();
            requireValue(bytes.length === state.size && input.read_bytes(1, null).get_size() === 0);
            const data = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
            // Exact encoding also rejects duplicate fields, extra data and partial writes.
            const canonical = encode(data);
            requireValue(canonical.length === bytes.length && bytes.every((byte, i) => byte === canonical[i]));
            return Object.freeze(data);
        } finally { input.close(null); }
    }
    function remember(directory, pin) {
        const bytes = encode({directory, pin});
        const {file, token:existing} = locate(true);
        requireValue(!existing);
        // Exclusive creation prevents stale windows from overwriting another choice.
        const output = file.create(Gio.FileCreateFlags.PRIVATE, null);
        try {
            const [ok, count] = output.write_all(bytes, null);
            requireValue(ok && count === bytes.length && GLib.fsync(output.get_fd()) === 0);
        } finally { output.close(null); }
        const stored = read();
        requireValue(stored?.directory === directory && stored.pin === pin);
        return stored;
    }
    function forget() {
        const current = locate();
        if (current?.token) {
            requireValue(observed === current.token);
            current.file.delete(null);
        }
        observed = null;
        requireValue(!locate()?.token);
    }
    return {
        read: () => checked(read),
        remember: (directory, pin) => checked(() => remember(directory, pin)),
        forget: () => checked(forget),
    };
}
