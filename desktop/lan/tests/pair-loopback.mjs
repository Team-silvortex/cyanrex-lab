// Optional Linux controller integration. Build cyanrex-node and cyanrex-pair first.
// Discovery rows are synthetic. Only the two loopback-only Rust modes open sockets.
// No production launcher accepts this adapter or a user-selected executable.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import {Panel} from '../panel.mjs';
import {PairPanel} from '../pair-panel.mjs';
import {parsePairLine} from '../pair-codec.mjs';
import {launchPair, monitorPair} from '../pair-transport.mjs';

const PAIR = Gio.File.new_for_uri(import.meta.url).get_parent()
    .resolve_relative_path('../../../engine/target/debug/cyanrex-pair').get_path();
const ms = () => GLib.get_monotonic_time() / 1000;
const unix = () => Math.floor(Date.now() / 1000);
const workers = new Set();
const ignore = () => {};
function check(ok, reason) { if (!ok) throw new Error(reason); }

// Each read runs the desktop window in a new process, with no inherited panel,
// selection or registry. Only public test identities and expectations cross over.
const restartViews = ARGV.length === 1 && ARGV[0] === '--restart';
check(restartViews || !ARGV.length, 'expected no arguments or --restart');
function coldRead(directory, local, revision, claims, mode = 'manual') {
    const script = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('pair-restart.mjs');
    const files = ['bin', 'head'].map(ext => Gio.File.new_for_path(directory + '/node-pairings-v1.' + ext));
    const before = files.map(file => file.load_bytes(null)[0]);
    const reader = Gio.Subprocess.new(['/usr/bin/timeout', '-k', '2', '30', '/usr/bin/gjs', '-m',
        script.get_path(), directory, local, String(revision), JSON.stringify(claims), mode],
        Gio.SubprocessFlags.STDOUT_PIPE);
    const [, output] = reader.communicate_utf8(null, null);
    check(reader.get_successful() && output === 'Desktop cold read passed\n',
        'desktop ' + mode + ' failed for ' + GLib.path_get_basename(directory) + ' at revision ' + revision);
    check(files.every((file, i) => before[i].equal(file.load_bytes(null)[0])), 'cold read changed registry');
}

function identity() {
    const status = new TextDecoder().decode(GLib.file_get_contents('/proc/self/status')[1]);
    const ids = name => status.split('\n').find(line => line.startsWith(name + ':'))
        .split(':')[1].trim().split(/\s+/);
    return ['--uid', ids('Uid')[0], '--gid', ids('Gid')[0], '--groups', ids('Groups').join(',') || 'none'];
}

function issueCertificate(root) {
    const launcher = new Gio.SubprocessLauncher({flags:
        Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE});
    launcher.set_cwd(root);
    function openssl(...args) {
        const command = launcher.spawnv(['/usr/bin/timeout', '10', '/usr/bin/openssl', ...args]);
        command.wait(null);
        check(command.get_successful(), 'disposable TLS setup failed');
    }
    const key = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes'];
    openssl('req', '-x509', ...key, '-days', '1', '-subj', '/CN=Disposable test issuer',
        '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
        '-keyout', 'ca.key', '-out', 'ca.pem');
    openssl('req', '-new', ...key, '-subj', '/CN=Disposable test server',
        '-keyout', 'server.key', '-out', 'server.csr');
    GLib.file_set_contents(root + '/leaf.ext', 'subjectAltName=IP:127.0.0.1\n' +
        'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n');
    openssl('x509', '-req', '-in', 'server.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-set_serial', '2',
        '-out', 'server.pem', '-days', '1', '-extfile', 'leaf.ext');
    for (const name of ['ca.pem', 'server.pem', 'server.key'])
        check(GLib.chmod(root + '/' + name, 0o600) === 0, 'private fixture permissions');
}

function waitFor(done, reason) {
    if (done()) return;
    const loop = new GLib.MainLoop(null, false);
    const limit = ms() + 8000;
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5, () => {
        if (!done() && ms() < limit) return GLib.SOURCE_CONTINUE;
        loop.quit();
        return GLib.SOURCE_REMOVE;
    });
    loop.run();
    check(done(), reason);
}

function awaitPhase(panel, phase, busy = false) {
    waitFor(() => !panel.busy || (busy && panel.state.phase === phase), 'worker did not reach ' + phase);
    check(panel.state.phase === phase && panel.busy === busy, 'expected ' + phase + ', got ' + panel.state.phase);
    return panel.state;
}

// Translate the mock advertised port to an ephemeral loopback port. Validate
// the native ready row first and map only its port back to the advertised one.
// All proof, approval, status and storage rows cross the actual pipes unedited.
function adapter() {
    let port = 0;
    return (argv, handlers) => {
        const mode = argv[0];
        const hooks = {...handlers, closed(code) { workers.delete(worker); handlers.closed(code); }};
        let worker;
        if (['identity-init', 'identity-show', 'init', 'show', 'rotate-local', 'revoke'].includes(mode)) {
            worker = launchPair(argv, hooks);
        } else {
            const accept = mode === 'accept-lan';
            check((accept || mode === 'connect-lan') && argv[15] === '--port' && argv[16] === '4433'
                && argv[17] === '--interface' && argv[18] === 'mock0' && argv[19] === '--address'
                && argv[21] === '--peer-address' && argv[23] === (accept ? '--cert' : '--instance')
                && argv[25] === (accept ? '--key' : '--ca'), 'unexpected panel route');
            if (accept) {
                port = 0;
                hooks.line = text => {
                    if (port) return handlers.line(text);
                    const ready = parsePairLine(text);
                    check(ready.kind === 'ready', 'missing listener receipt');
                    port = ready.port;
                    handlers.line(JSON.stringify({...ready, port: 4433}));
                };
            } else {
                check(port >= 1024 && port <= 65535, 'listener not ready');
            }
            const args = [PAIR, accept ? 'accept-local' : 'connect-local', ...argv.slice(1, 16),
                String(port), ...argv.slice(accept ? 23 : 25)];
            const child = Gio.Subprocess.new(args, Gio.SubprocessFlags.STDIN_PIPE |
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            worker = monitorPair(child, hooks);
        }
        workers.add(worker);
        return worker;
    };
}

function node(ids, launch, root, name, address) {
    const dir = root + '/' + name;
    check(GLib.mkdir(dir, 0o700) === 0, 'directory setup');
    let watch;
    const discovery = new Panel(ids, (_args, hooks) => {
        watch = hooks;
        return {stop: ignore, abort: ignore};
    }, ignore, unix, ms);
    const panel = new PairPanel(ids, launch, discovery, ignore, ms);
    const authority = '8b075b0b-8118-4c37-9224-337ba22f40c6';
    function select(other) {
        const now = unix();
        const advertisement = JSON.stringify({schema_version:1, node_fingerprint:panel.pin, authority_id:authority,
            protocol:{min:3,max:3}, offered_capabilities:[], required_capabilities:[],
            issued_at:now, expires_at:now + 180, hints:[{kind:'direct',address}]});
        const ticket = discovery.review({network:'mock0', instance:name, host:name, duration:60, advertisement});
        check(discovery.confirm(ticket), 'discovery start');
        watch.line(JSON.stringify({schema_version:1, kind:'unverified_lan_watch', snapshot_only:true,
            verified:false, name_ownership_verified:false, revision:1, phase:'active', outcome:null,
            withdrawal_sent:false, candidates:[{verified:false, instance:other.name,
                claimed_node_fingerprint:other.panel.pin, claimed_authority_id:authority,
                negotiated_protocol:3, compatible_capabilities:[], connection_hints:[other.address],
                advertisement_expires_at:now + 180}]}));
        const choice = discovery.select(discovery.state.candidates[0]);
        check(choice && discovery.current(choice), 'selection failed');
        return choice;
    }
    function stop() {
        discovery.stop();
        watch.line(JSON.stringify({schema_version:1, kind:'unverified_lan_watch', snapshot_only:true,
            verified:false, name_ownership_verified:false, revision:2, phase:'withdrawn', outcome:'withdrawn',
            withdrawal_sent:true, candidates:null}));
        watch.eof();
        watch.closed(0);
        check(!discovery.busy && discovery.state.phase === 'withdrawn', 'synthetic watch still active');
    }
    function load(create = false) {
        check(panel.open(dir, create), 'open identity');
        awaitPhase(panel, 'identity');
        check(panel.registry(create), 'open registry');
        awaitPhase(panel, 'registry');
        return panel.book;
    }
    check(load(true).revision === 0, 'registry not empty');
    return {name, address, panel, load, select, stop};
}

function exercise(root) {
    const launch = adapter();
    const ids = identity();
    const left = node(ids, launch, root, 'left', '10.1.2.3:4433');
    const right = node(ids, launch, root, 'right', '10.1.2.4:4444');
    const a = left.panel, b = right.panel;
    const leftPin = a.pin, previous = b.pin;
    function restart(stage, leftRevision, leftClaims, rightRevision, rightState) {
        if (!restartViews) return;
        check(!workers.size && !a.busy && !b.busy, 'pairing process still running at restart');
        coldRead(root + '/left', leftPin, leftRevision, leftClaims);
        coldRead(root + '/right', b.pin, rightRevision, [[leftPin, rightState]]);
        print('Desktop cold reads passed on both sides: ' + stage);
    }
    // Compare the same public claims with each local snapshot, without opening another watch.
    const claim = (local, pin) => ({local, pin, protocol:3});
    const original = claim(a.pin, previous);
    const reverse = claim(previous, a.pin);
    function expectRecord(panel, choice, state) {
        const before = panel.book;
        check(panel.recognize(choice).state === state, 'expected local record ' + state);
        check(!panel.busy && panel.book === before, 'recognition changed the local snapshot');
    }
    expectRecord(a, original, 'unpaired');
    expectRecord(b, reverse, 'unpaired');
    function exchange(extra, interrupt = false) {
        const choice = left.select(right);
        const accept = {role:'accept-lan', cert:root + '/server.pem', key:root + '/server.key', ...extra};
        check(!a.pair(choice, {...accept, pin:a.pin}), 'incorrect peer accepted');
        check(a.pair(choice, {...accept, pin:b.pin}), 'accept');
        awaitPhase(a, 'ready', true);
        const incoming = right.select(left);
        check(b.pair(incoming, {role:'connect-lan', ca:root + '/ca.pem', pin:a.pin}), 'connect');
        const first = awaitPhase(a, 'review', true), second = awaitPhase(b, 'review', true);
        check(first.row.comparison_code === second.row.comparison_code && first.row.peer_node === b.pin
            && second.row.peer_node === a.pin, 'proof mismatch');
        check(!a.respond(first, 'wrong'), 'bad code accepted');
        check(a.respond(first, second.row.comparison_code) && b.respond(second, first.row.comparison_code),
            'code entry');
        const one = awaitPhase(a, 'approval', true), two = awaitPhase(b, 'approval', true);
        check(!a.respond(one, one.row.signature), 'own signature accepted');
        check(a.respond(one, two.row.signature), 'peer signature rejected');
        const receipt = awaitPhase(a, extra.confirm ? 'confirmed_existing' : 'saved');
        check(receipt.row.remote_saved === null && b.state === two, 'independent local save');
        expectRecord(a, choice, extra.confirm ? 'active' : 'unloaded');
        if (interrupt) {
            b.cancel();
            awaitPhase(b, 'interrupted');
        } else {
            check(b.respond(two, one.row.signature), 'second signature rejected');
            check(awaitPhase(b, 'saved').row.remote_saved === null, 'independent peer save');
        }
        expectRecord(b, incoming, 'unloaded');
        left.stop();
        right.stop();
        check(!workers.size, 'child not reaped');
    }
    exchange({}, true);
    restart('one-sided save', 1, [[previous, 'active']], 0, 'unpaired');
    check(left.load().revision === 1 && right.load().peers.length === 0, 'one-sided persistence');
    expectRecord(a, original, 'active');
    expectRecord(b, reverse, 'unpaired');
    exchange({confirm:true});
    restart('confirmed pair', 1, [[previous, 'active']], 1, 'active');
    if (restartViews) {
        for (const name of ['left', 'right'])
            check(GLib.mkdir(root + '/' + name + '-config', 0o700) === 0, 'private configuration setup');
        coldRead(root + '/left', leftPin, 1, [[previous, 'active']], 'remember');
        coldRead(root + '/right', previous, 1, [[leftPin, 'active']], 'remember');
        print('Both desktop windows remembered their own identity directory');
    }
    check(left.load().revision === 1 && right.load().revision === 1, 'confirmation rewrote active end');
    expectRecord(a, original, 'active');
    expectRecord(b, reverse, 'active');
    check(b.manage(), 'rotate');
    check(b.respond(awaitPhase(b, 'confirm_rotation', true), previous), 'rotation confirmation');
    awaitPhase(b, 'rotated');
    check(b.pin !== previous && b.book.peers[0].state === 'needs_approval', 'rotation state');
    restart('local rotation', 1, [[previous, 'active'], [b.pin, 'unpaired']], 2, 'needs_approval');
    if (restartViews) {
        coldRead(root + '/left', leftPin, 1, [[previous, 'active'], [b.pin, 'unpaired']], 'restore');
        // The right side still remembers its previous fingerprint after the out-of-process rotation.
        coldRead(root + '/right', previous, 2, [], 'changed');
        print('Desktop restored the matching identity and declined the changed one');
    }
    const replacement = claim(a.pin, b.pin);
    const rotatedLocal = claim(b.pin, a.pin);
    expectRecord(b, reverse, 'mismatch');
    expectRecord(b, rotatedLocal, 'needs_approval');
    expectRecord(a, original, 'active');
    expectRecord(a, replacement, 'unpaired');
    exchange({replace:previous});
    restart('replacement', 2, [[previous, 'rotated', b.pin], [b.pin, 'active']], 3, 'active');
    const history = left.load().peers;
    check(history[0].state === 'rotated' && history[0].successor === b.pin && history[1].state === 'active'
        && history[1].node_fingerprint === b.pin, 'replacement history');
    expectRecord(a, original, 'rotated');
    expectRecord(a, replacement, 'active');
    check(a.manage(b.pin), 'revoke');
    const prompt = awaitPhase(a, 'confirm_revoke', true);
    check(!a.respond(prompt, previous) && a.respond(prompt, b.pin), 'revocation target');
    awaitPhase(a, 'revoked');
    restart('local revocation', 3, [[previous, 'rotated', b.pin], [b.pin, 'revoked']], 3, 'active');
    expectRecord(a, replacement, 'revoked');
    check(left.load().peers[1].state === 'revoked' && right.load().peers[0].state === 'active',
        'revocation must remain local');
    expectRecord(a, original, 'rotated');
    expectRecord(a, replacement, 'revoked');
    expectRecord(b, rotatedLocal, 'active');
    if (restartViews) {
        // Read the current revision, including revocation, rather than replaying the saved snapshot.
        coldRead(root + '/left', leftPin, 3, [[previous, 'rotated', b.pin], [b.pin, 'revoked']], 'forget');
        coldRead(root + '/left', leftPin, 3, [], 'forgotten');
        print('Desktop restored the latest records and started empty after forgetting');
        // Simulate an unfinished write only after all normal reads of this disposable registry.
        const pending = Gio.File.new_for_path(root + '/left/node-pairings-v1.pending');
        pending.create(Gio.FileCreateFlags.PRIVATE, null).close(null);
        coldRead(root + '/left', leftPin, 'pending', []);
        check(pending.query_exists(null), 'reader removed an unfinished write');
        print('Desktop cold read declined an unfinished registry write');
    }
}

const root = GLib.dir_make_tmp('cyanrex-pair-loopback-XXXXXX');
try {
    issueCertificate(root);
    exercise(root);
} finally {
    for (const child of workers) child.abort();
    waitFor(() => !workers.size, 'live test worker');
    for (const name of ['left', 'right']) {
        const dir = root + '/' + name;
        const config = dir + '-config';
        if (GLib.file_test(config, GLib.FileTest.IS_DIR)) {
            const app = config + '/cyanrex-lab';
            if (GLib.file_test(app, GLib.FileTest.IS_DIR)) {
                GLib.unlink(app + '/lan-identity-v1.json');
                check(GLib.rmdir(app) === 0, 'preference cleanup');
            }
            check(GLib.rmdir(config) === 0, 'configuration cleanup');
        }
        if (!GLib.file_test(dir, GLib.FileTest.IS_DIR)) continue;
        for (const file of ['node-identity-v1.pk8', 'node-identity-v1-1.pk8', 'node-identity-v1.pending',
            'node-pairings-v1.bin', 'node-pairings-v1.head', 'node-pairings-v1.pending'])
            GLib.unlink(dir + '/' + file);
        check(GLib.rmdir(dir) === 0, 'identity cleanup');
    }
    for (const file of ['ca.key', 'ca.pem', 'server.csr', 'server.key', 'server.pem', 'leaf.ext'])
        GLib.unlink(root + '/' + file);
    check(GLib.rmdir(root) === 0, 'TLS cleanup');
}
print('Two-panel loopback proof, interrupted save, confirmation, rotation, replacement and revocation passed');
