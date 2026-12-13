// No shell, external executable selection, stderr forwarding or implicit retry.
import Gio from 'gi://Gio';
import {monitor} from './transport.mjs';

const debug = Gio.File.new_for_uri(import.meta.url).get_parent()
    .resolve_relative_path('../../engine/target/debug');
const NODE = debug.get_child('cyanrex-node').get_path();
const PAIR = debug.get_child('cyanrex-pair').get_path();

// Limit the panel to the exact command forms it supports. The Rust entrypoints
// independently validate every value, the actual process and the bound identity.
function command(args) {
    if (!Array.isArray(args) || args.length < 9 || args.length > 29) throw new Error();
    const argv = [...args];
    const mode = argv[0];
    const node = mode === 'identity-init' || mode === 'identity-show';
    const flags = ['--uid', '--gid', '--groups', '--directory'];
    if (!node) {
        flags.push('--local-node');
        switch (mode) {
        case 'init':
        case 'show':
            break;
        case 'rotate-local':
            flags.push('--revision');
            break;
        case 'revoke':
            flags.push('--revision', '--peer-node');
            break;
        case 'accept-lan':
        case 'connect-lan':
            flags.push('--peer-node', '--protocol', '--port', '--interface', '--address', '--peer-address');
            if (mode === 'accept-lan') flags.push('--cert', '--key');
            else flags.push('--instance', '--ca');
            if (['--replace', '--confirm-existing'].includes(argv.at(-2))) flags.push(argv.at(-2));
            break;
        default:
            throw new Error();
        }
    }
    if (argv.length !== flags.length * 2 + 1 || flags.some((flag, i) => argv[2 * i + 1] !== flag))
        throw new Error();
    const encoder = new TextEncoder();
    let remaining = node ? 8192 : 20480;
    for (const arg of argv) {
        if (typeof arg !== 'string' || !arg.length || arg.length > 4096 || /[\p{Cc}\p{Cs}]/u.test(arg))
            throw new Error();
        const size = encoder.encode(arg).length;
        if (size > 4096 || size > remaining) throw new Error();
        remaining -= size;
    }
    return [node ? NODE : PAIR, ...argv];
}

function decision(text) {
    return typeof text === 'string' && text.length < 144 && (
        text === 'decline' || /^(?:approve|confirm-existing|rotate|revoke) [a-f0-9]{64}$/.test(text)
        || /^replace [a-f0-9]{64} [a-f0-9]{64}$/.test(text) || /^peer [a-f0-9]{128}$/.test(text)
    );
}

// Also used with synthetic pipe peers. The controller owns the review state
// and decides which of these inputs, if any, is valid for the current prompt.
export function monitorPair(child, handlers) {
    return monitor(child, handlers, {maxRowBytes: 65536, decision});
}

export function launchPair(argv, handlers) {
    try {
        const {line, fault, closed, eof = () => {}} = handlers;
        if ([line, fault, closed, eof].some(callback => typeof callback !== 'function'))
            throw new Error();
        const child = Gio.Subprocess.new(command(argv), Gio.SubprocessFlags.STDIN_PIPE
            | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        return monitorPair(child, {line, fault, closed, eof});
    } catch {
        throw new Error('Pairing worker unavailable');
    }
}
