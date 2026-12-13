// Invoked once per disposable node and checkpoint by pair-loopback.mjs.
// Only the discovery stream is synthetic. Both reads use the real Rust tools.
import Gtk from 'gi://Gtk?version=4.0';
import {createWindow} from '../window.mjs';
import {resolveLanguage} from '../labels.mjs';
import {launchPair} from '../pair-transport.mjs';
import {identityPreference} from '../identity-preference.mjs';
import {check, click, containsText, processIdentity, waitFor} from './pair-gtk.mjs';

const [directory, local, revision, expected, mode] = ARGV;
check(['manual', 'remember', 'restore', 'changed', 'forget', 'forgotten'].includes(mode), 'invalid restart mode');
const config = directory + '-config';
const preference = mode === 'manual' ? null : identityPreference(config);
const restoring = mode === 'restore' || mode === 'forget' || mode === 'changed';
const claims = JSON.parse(expected);
const records = claims.filter(([, state]) => state !== 'unpaired');
const {discovery: d, pairing: k} = resolveLanguage('zh_CN');
const labels = {active: d.pairedPin, needs_approval: d.pendingPin, unpaired: d.newPin,
    rotated: d.retiredPin, revoked: d.revokedPin};
const authority = '8b075b0b-8118-4c37-9224-337ba22f40c6';
let watch, stopped = false, unexpected = false, exits = 0, snapshot = 0;
const permitted = [];
if (restoring) {
    permitted.push('identity-show');
    if (mode !== 'changed') permitted.push('show');
}
let status = null, confirming = false;

function deny() {
    unexpected = true;
    throw new Error('unexpected desktop operation');
}
function readOnly(args, hooks) {
    if (!permitted.length || args[0] !== permitted.shift() || args[7] !== '--directory' || args[8] !== directory
        || (args[0] === 'show' && (args[9] !== '--local-node' || args[10] !== local))) deny();
    return launchPair(args, {...hooks, closed(code) { status = code; hooks.closed(code); }});
}
function observe(args, hooks) {
    if (!confirming || watch || args[0] !== 'watch-lan' || JSON.parse(args[22]).node_fingerprint !== local) deny();
    watch = hooks;
    return {stop() { stopped = true; }, abort: deny};
}

Gtk.init();
const ui = createWindow(processIdentity(), observe, 'zh_CN', () => { exits++; }, readOnly, undefined, preference);
const {keys} = ui;
const {controller} = keys;
function read(button, operation, expectedStatus = 0) {
    permitted.push(operation);
    status = null;
    click(button, operation);
    waitFor(() => !controller.busy, 'read timeout');
    check(!unexpected && !permitted.length && status === expectedStatus, 'unexpected read or exit code');
}
function report(candidates) {
    const done = candidates === null;
    watch.line(JSON.stringify({schema_version: 1, kind: 'unverified_lan_watch', snapshot_only: true,
        verified: false, name_ownership_verified: false, revision: ++snapshot, candidates,
        phase: done ? 'withdrawn' : 'active', outcome: done ? 'withdrawn' : null, withdrawal_sent: done}));
}
function announce(pin) {
    // All observations reuse this new name and endpoint, including unrelated keys.
    report([{verified: false, instance: 'renamed-peer', claimed_node_fingerprint: pin,
        claimed_authority_id: authority, negotiated_protocol: 3, compatible_capabilities: [],
        connection_hints: ['10.42.0.7:4555'], advertisement_expires_at: Math.floor(Date.now() / 1000) + 120}]);
    return ui.list.get_row_at_index(0);
}
function recordRow(widget, pin) {
    if (!widget.visible) return null;
    // A successor is nested under a field. Only the primary pin directly belongs to the row.
    if (widget instanceof Gtk.Label && widget.label === pin && widget.get_parent().has_css_class('details'))
        return widget.get_parent();
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        const row = recordRow(child, pin);
        if (row) return row;
    }
    return null;
}
function inspect(row, pin, state) {
    check(containsText(row, pin) && containsText(row, labels[state]) && containsText(row, d.unverified),
        'wrong list state ' + state);
    const button = row.get_child().get_last_child();
    check(button.label === (state === 'unpaired' ? k.pick : d.inspect), 'wrong list action');
    click(button, 'review claim');
    const c = keys.controls;
    check(keys.page.get_parent().visible_child_name === 'keys' && c.record.label === labels[state]
        && containsText(c.record.get_parent(), pin) && containsText(keys.page, d.unverified), 'wrong detail state');
    if (state === 'rotated' || state === 'revoked') {
        check(!c.submit && !c.role && !c.pin, 'read-only peer opened a form');
    } else {
        check(!c.pin.text && !c.ca.text && !c.submit.is_sensitive(), 'inherited approval');
        if (state === 'active') check(c.confirm && !c.confirm.active, 'preconfirmed existing record');
        if (state === 'needs_approval') check(!c.confirm, 'rotation must require fresh approval');
        if (restoring) {
            c.pin.text = pin.slice(0, 8);
            check(!keys.forget.visible && !keys.remember.visible, 'profile edit exposed in pairing form');
            keys.forget.emit('clicked');
            check(keys.controls === c && c.pin.text === pin.slice(0, 8), 'profile action reset pairing form');
            checkPreference();
        }
    }
    click(ui.keysButton, 'return to nearby nodes');
}

function startObservation() {
    click(ui.keysButton, 'discovery');
    ui.network.text = 'mock0';
    ui.instance.text = 'restarted';
    ui.host.text = 'restarted-local';
    ui.authorityId.text = authority;
    ui.endpoint.text = '10.42.0.6:4555';
    click(ui.review, 'preview');
    check(ui.fingerprint.label === local && !ui.allow.active && !watch, 'wrong preview after restart');
    ui.allow.active = true;
    check(!watch, 'opt-in without confirmation started discovery');
    confirming = true;
    click(ui.confirm, 'confirm synthetic observation');
    confirming = false;
    return announce(claims[0][0]);
}
function verifyRecords() {
    const book = controller.book;
    check(book?.local_node === local && String(book.revision) === revision && book.peers.length === records.length,
        'wrong cold registry revision, owner or size');
    for (const [pin, state, successor = null] of records) {
        const entry = book.peers.find(p => p.node_fingerprint === pin);
        check(entry?.state === state && entry.protocol === 3 && entry.successor === successor,
            'wrong cold registry record');
        const row = recordRow(keys.page, pin);
        check(row && containsText(row, k[state]) && containsText(row, d.protocol + ' 3')
            && containsText(row, k.revoke) === ['active', 'needs_approval'].includes(state),
            'wrong peer, state or action in keys view');
        check(containsText(row, k.next) === !!successor && (!successor || containsText(row, successor)),
            'wrong successor in keys view');
    }
    if (!records.length) check(containsText(keys.page, k.empty), 'expected empty registry');
    return book;
}
function verifyClaims(initial, book) {
    check(ui.list.get_row_at_index(0) === initial && ui.recordSource.label === d.recordSource.replace('{revision}', revision),
        'observation must use the loaded registry revision');
    inspect(initial, claims[0][0], claims[0][1]);
    for (const [pin, state] of claims.slice(1)) inspect(announce(pin), pin, state);
    const unrelated = 'f'.repeat(64);
    inspect(announce(unrelated), unrelated, 'unpaired');
    check(controller.book === book && !stopped && !unexpected, 'inspection triggered an operation');
    click(ui.stop, 'stop synthetic observation');
    check(stopped, 'observation did not stop');
    report(null);
    watch.eof();
    watch.closed(0);
}

function checkPreference() {
    const saved = identityPreference(config).read();
    check(saved?.directory === directory && saved.pin === local, 'remembered directory or fingerprint changed');
}
function manualStart() {
    check(!keys.directory.text && !controller.book && !controller.pin && !keys.controls.submit && status === null,
        'cold start inherited state');
    if (mode === 'forgotten') {
        check(identityPreference(config).read() === null, 'forgotten directory reappeared');
        return;
    }
    click(ui.keysButton, 'pairing and keys');
    keys.directory.text = directory;
    if (revision === 'pending') {
        read(keys.load, 'identity-show', 74);
        check(!controller.pin && !controller.book && !keys.init.visible && !keys.refresh.visible
            && !keys.controls.submit && !watch && keys.message.visible && keys.message.label === k.failed
            && !containsText(keys.page, k.empty), 'unfinished write appeared as a usable or empty registry');
        return;
    }
    read(keys.load, 'identity-show');
    check(controller.pin === local && !controller.book, 'identity changed or registry read implicitly');
    if (mode === 'remember') {
        read(keys.refresh, 'show');
        verifyRecords();
        check(identityPreference(config).read() === null, 'read implicitly saved a preference');
        click(keys.remember, 'remember directory');
        checkPreference();
        return;
    }
    const initial = startObservation();
    check(containsText(initial, d.noRecords) && containsText(initial, d.unverified), 'premature recognition');
    click(ui.keysButton, 'pairing and keys');
    read(keys.refresh, 'show');
    const book = verifyRecords();
    click(ui.keysButton, 'discovery');
    verifyClaims(initial, book);
}
function restoredStart() {
    check(!permitted.length && status === 0 && keys.page.get_parent().visible_child_name === 'keys',
        'unexpected restore commands or page');
    checkPreference();
    if (mode === 'changed') {
        check(controller.state.phase === 'restoreChanged' && !controller.pin && !controller.book
            && !keys.init.visible && !keys.refresh.visible && !keys.controls.submit,
            'changed identity opened or reused the previous registry');
        return;
    }
    check(controller.state.phase === 'restored' && controller.pin === local && keys.directory.text === directory,
        'cold restore did not load the recorded identity');
    const book = verifyRecords();
    verifyClaims(startObservation(), book);
    if (mode === 'forget') {
        click(ui.keysButton, 'pairing and keys');
        click(keys.forget, 'forget directory');
        check(identityPreference(config).read() === null, 'directory preference still present');
    }
}

ui.window.present();
waitFor(() => ui.window.get_mapped() && !controller.busy, 'window did not finish starting');
check(!watch && !unexpected && !ui.allow.active && !ui.list.get_row_at_index(0), 'discovery on startup');
if (restoring) restoredStart();
else manualStart();
ui.window.close();
waitFor(() => exits > 0, 'window did not close');
check(exits === 1 && !unexpected, 'unexpected operation on exit');
print('Desktop cold read passed');
