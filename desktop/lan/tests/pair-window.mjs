// Real GTK. Both launchers are in-memory peers and cannot access a key, a socket or a clipboard.
import Gtk from 'gi://Gtk?version=4.0';
import GLib from 'gi://GLib';
import {createWindow} from '../window.mjs';
import {languages, resolveLanguage} from '../labels.mjs';
import {check, click, containsText} from './pair-gtk.mjs';

Gtk.init();
const local = 'a'.repeat(64), peer = 'b'.repeat(64), code = 'c'.repeat(64);
const signature = 'd'.repeat(128), received = 'e'.repeat(128);
const ids = ['--uid','1000','--gid','1000','--groups','none'];
const now = Math.floor(Date.now() / 1000);
const ad = {schema_version: 1, node_fingerprint: local,
    authority_id: '8b075b0b-8118-4c37-9224-337ba22f40c6', protocol: {min: 1, max: 3},
    offered_capabilities: [], required_capabilities: [], issued_at: now - 1, expires_at: now + 160,
    hints: [{kind: 'direct', address: '10.23.0.1:4300'}]};
const candidate = {verified: false, instance: 'studio-north', claimed_node_fingerprint: peer,
    claimed_authority_id: ad.authority_id, negotiated_protocol: 3, compatible_capabilities: [],
    connection_hints: ['10.23.0.2:4433'], advertisement_expires_at: now + 100};
const identity = {node_fingerprint: local, algorithm: 'ed25519', public_key: code, local_only: true, paired: false};
const record = {node_fingerprint: peer, state: 'active', protocol: 3, successor: null};
const book = {kind: 'registry', local_only: true, revision: 0, local_node: local, peers: []};
const pins = {local_node: local, peer_node: peer};
const proof = {kind: 'review', ...pins, protocol: 3, replace: null, revision: 0, comparison_code: code,
    compare_independently: true, confirm_existing: false, input: 'approve OTHER_CODE or decline'};
const receipt = {kind: 'saved', ...pins, revision: 1, remote_saved: null};

function settle() {
    const loop = new GLib.MainLoop(null, false);
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 60, () => { loop.quit(); return GLib.SOURCE_REMOVE; });
    loop.run();
}

function exercise(locale, accepting, compareOnly = false) {
    const operations = [];
    let exits = 0, watch;
    function launch(args, handlers) {
        const child = {args, ...handlers, sent: [], stops: 0, aborts: 0,
            stop() { this.stops++; }, abort() { this.aborts++; },
            send(text) { this.sent.push(text); return true; },
            emit(row) { this.line(JSON.stringify({schema_version: 1, ...row})); },
            finish(row) { this.emit(row); this.eof(); this.closed(0); }};
        if (args[0] === 'watch-lan') watch = child;
        else operations.push(child);
        return child;
    }
    let unix = now;
    const ui = createWindow(ids, launch, locale, () => { exits++; }, launch, () => unix);
    const lang = resolveLanguage(locale);
    const next = resolveLanguage(lang.code === 'zh-Hant' ? 'es' : 'zh-Hant');
    const choose = target => { ui.language.selected = languages.indexOf(target); };
    const keys = ui.keys;
    const last = () => operations.at(-1);
    const nearby = (i = 0) => ui.list.get_row_at_index(i).get_child().get_last_child();
    const shows = (i, text) => containsText(ui.list.get_row_at_index(i), text);
    const snapshots = (revision, candidates) => watch.emit({kind: 'unverified_lan_watch', snapshot_only: true,
        verified: false, name_ownership_verified: false, revision, phase: 'active', candidates,
        outcome: null, withdrawal_sent: false});
    const inspect = stage => {
        settle();
        check(ui.window.get_width() <= 1100 && ui.window.get_height() <= 820, 'display overflow ' + stage);
    };
    ui.window.present();
    inspect('home');
    function compareLocalRecords() {
        const d = lang.discovery;
        const prior = 'd'.repeat(64), revoked = 'e'.repeat(64);
        const records = [{...record, node_fingerprint:prior, state:'rotated', successor:peer}, record,
            {...record, node_fingerprint:code, state:'needs_approval'},
            {...record, node_fingerprint:revoked, state:'revoked'}];
        const peers = [peer, code, prior, revoked, 'f'.repeat(64)].map((pin, i) => ({
            ...candidate, claimed_node_fingerprint:pin, instance:'studio-' + i,
            connection_hints:['10.23.0.' + (i + 2) + ':4433'],
        }));
        ui.network.text = 'enp3s0';
        ui.instance.text = 'studio';
        ui.host.text = 'studio-host';
        ui.manualJson.active = true;
        ui.advertisement.buffer.text = JSON.stringify(ad);
        click(ui.review);
        ui.allow.active = true;
        click(ui.confirm);
        snapshots(1, peers);
        check(ui.recordSource.label === d.readRecords && shows(0, d.noRecords) && !operations.length,
            'no automatic registry read or unpaired claim before a read');
        const first = ui.list.get_row_at_index(0);
        click(ui.keysButton);
        keys.directory.text = '/tmp/example-keys';
        click(keys.load);
        last().finish(identity);
        click(keys.refresh);
        last().finish({...book, revision:5, peers:records});
        click(ui.keysButton);
        check(ui.recordSource.label === d.recordSource.replace('{revision}', '5') && ui.unverified.label === d.unverified
            && ui.unverified.is_visible() && ui.list.get_row_at_index(0) === first, 'local snapshot must retain unverified rows');
        check(shows(0,d.pairedPin) && shows(1,d.pendingPin) && shows(2,d.retiredPin)
            && shows(3,d.revokedPin) && shows(4,d.newPin), 'mixed local records');
        check(peers.every((_, i) => shows(i, d.unverified)), 'every local record is still an unverified claim');
        inspect('local records');
        choose(next);
        check(shows(0,next.discovery.pairedPin) && nearby().label === next.discovery.inspect
            && shows(3,next.discovery.revokedPin) && ui.list.get_row_at_index(0) === first
            && ui.recordSource.label === next.discovery.recordSource.replace('{revision}', '5'), 'translate in place');
        choose(lang);
        for (const [i, expected] of [[1,d.pendingPin],[2,d.retiredPin],[3,d.revokedPin]]) {
            click(nearby(i));
            check(keys.controls.record.label === expected && containsText(keys.page, d.unverified),
                'list and detail must agree without treating a record as authentication');
            if (i === 1) check(keys.controls.pin.text === '' && !keys.controls.submit.sensitive, 'fresh approval needed');
            else check(!keys.controls.submit && !keys.controls.role, 'retired records are read-only');
            click(ui.keysButton);
        }
        check(operations.length === 2 && !watch.stops, 'inspection cannot launch or stop anything');
        snapshots(2, [{...candidate, negotiated_protocol:4}]);
        const mismatch = d.pairedPin + '\n' + d.protocolConflict.replace('{protocol}','3');
        check(shows(0,mismatch), 'incompatible protocol must be visible');
        click(nearby());
        check(keys.controls.record.label === mismatch && !keys.controls.submit, 'no pairing on protocol conflict');
        click(ui.keysButton);
        snapshots(3, [candidate]);
        click(nearby());
        const old = keys.controls;
        old.ca.text = '/tmp/fixture/ca.pem';
        old.pin.text = peer;
        check(!old.submit.sensitive && !old.confirm.active, 'a paired fingerprint must not preapprove another round');
        old.confirm.active = true;
        check(old.submit.sensitive, 'simulated form ready before conflict');
        snapshots(4, [candidate, {...candidate, instance:'duplicate', connection_hints:['10.23.0.9:4433']}]);
        check(!keys.controls.submit && containsText(keys.page, d.fingerprintConflict) && containsText(keys.page, d.unverified),
            'conflict immediately retires an open form and explains why');
        choose(next);
        check(containsText(keys.page, next.discovery.fingerprintConflict), 'translate a retired selection');
        choose(lang);
        click(ui.keysButton);
        check(shows(0,d.fingerprintConflict) && shows(1,d.fingerprintConflict)
            && !nearby().is_sensitive() && !nearby(1).is_sensitive(), 'conflicting fingerprints');
        nearby().emit('clicked');
        check(keys.page.get_parent().visible_child_name === 'discovery' && !keys.controls.role
            && !keys.controls.submit && !shows(0,d.pairedPin), 'a disabled claim cannot open a form');
        snapshots(5, [candidate, {...candidate, claimed_node_fingerprint:code}]);
        check(shows(0,d.fingerprintConflict) && shows(1,d.fingerprintConflict)
            && !nearby().is_sensitive() && !nearby(1).is_sensitive(), 'one route with two fingerprints');
        snapshots(6, [candidate, {...candidate, claimed_node_fingerprint:code, instance:'other'}]);
        check(shows(0,d.ambiguousClaim) && shows(1,d.ambiguousClaim)
            && !nearby().is_sensitive() && !nearby(1).is_sensitive(), 'endpoint conflict');
        snapshots(7, [{...candidate, advertisement_expires_at:now + 1}]);
        old.submit.emit('clicked');
        check(operations.length === 2 && !watch.stops, 'no reactivation of a retired confirmation');
        check(shows(0,d.pairedPin), 'matching claim before expiry');
        function waitForRoute(available) {
            const end = GLib.get_monotonic_time() + 2000000;
            while (nearby().is_sensitive() !== available && GLib.get_monotonic_time() < end) settle();
            check(nearby().is_sensitive() === available, 'incorrect route availability after clock change');
        }
        unix = now - 2;
        waitForRoute(false);
        check(shows(0,d.unavailableClaim), 'before the current announcement started');
        unix = now;
        waitForRoute(true);
        check(shows(0,d.pairedPin), 'current announcement becomes available again without a new event');
        click(nearby());
        check(!keys.controls.pin.text && !keys.controls.confirm.active, 'old confirmation cannot be reused');
        unix += 1;
        const expiryLimit = GLib.get_monotonic_time() + 2000000;
        while (keys.controls.submit && GLib.get_monotonic_time() < expiryLimit) settle();
        check(!keys.controls.submit && containsText(keys.page,d.expiredClaim) && containsText(keys.page,d.unverified),
            'expiry retires the open form');
        click(ui.keysButton);
        check(shows(0,d.expiredClaim) && !nearby().is_sensitive() && !shows(0,d.pairedPin),
            'expiry without a fresh watch event');
        snapshots(8, [candidate]);
        click(ui.keysButton);
        click(keys.controls.revocations[0]);
        last().emit({kind:'confirm_revoke', ...pins, revision:5, permanent:true, input:'revoke PEER_PIN or decline'});
        keys.controls.input.text = peer;
        click(keys.controls.submit);
        last().finish({...book, revision:6, peers:records.map(r =>
            r.node_fingerprint === peer ? {...r, state:'revoked'} : r)});
        click(ui.keysButton);
        check(shows(0,d.revokedPin) && ui.recordSource.label === d.recordSource.replace('{revision}','6'),
            'revoke updates existing observation without a new event');
        click(ui.keysButton);
        keys.directory.text = '/tmp/other-keys';
        click(ui.keysButton);
        check(shows(0,d.noRecords) && !shows(0,d.revokedPin), 'changing directory clears local labels');
        click(ui.keysButton);
        click(keys.load);
        last().finish({...identity, node_fingerprint:code});
        click(keys.refresh);
        last().finish({...book, local_node:code, revision:1, peers:[record]});
        click(ui.keysButton);
        check(shows(0,d.wrongIdentity) && ui.recordSource.label === lang.pairing.mismatch
            && operations.length === 5, 'other identity must not match the running announcement');
        click(ui.stop);
        check(!ui.recordSource.is_visible() && !ui.list.get_row_at_index(0), 'stop drops local comparison');
        watch.closed(74);
        ui.window.close();
        settle();
        check(exits === 1, 'record comparison exit');
        print('Local record comparison passed ' + locale);
    }
    if (compareOnly) return compareLocalRecords();
    click(ui.keysButton);
    check(!operations.length && !watch, 'no I/O on navigation');
    keys.directory.text = '/tmp/example-keys';
    click(keys.create);
    choose(next);
    check(!keys.controls.allow.active && !keys.controls.submit.sensitive
        && keys.controls.submit.label === next.pairing.create && keys.load.label === next.pairing.load
        && !operations.length, 'translation must not create an identity');
    click(keys.controls.cancel);
    choose(lang);
    inspect('keys');
    click(keys.load);
    last().finish(identity);
    click(keys.refresh);
    last().finish(book);
    click(ui.keysButton);
    ui.network.text = 'enp3s0';
    ui.instance.text = 'studio';
    ui.host.text = 'studio-host';
    ui.manualJson.active = true;
    ui.advertisement.buffer.text = JSON.stringify(ad);
    ui.manualJson.active = false;
    ui.authorityId.text = ad.authority_id;
    ui.endpoint.text = '10.23.0.1:443';
    click(ui.review);
    check(ui.warning.visible && ui.warning.label === lang.discovery.badEndpoint && !watch, 'low pairing port');
    inspect('guided warning');
    ui.endpoint.text = '10.23.0.1:4300';
    check(ui.protocol.text === '3', 'default pairing protocol');
    click(ui.review);
    check(ui.fingerprint.label === local && ui.summary.label === ui.endpoint.text
        && ui.previewClock.is_visible() && !ui.allow.active && !watch, 'offline local preview');
    choose(next);
    check(ui.manualJson.label === next.discovery.manualJson && ui.protocol.text === '3'
        && ui.authorityId.text === ad.authority_id && ui.advertisement.buffer.text === JSON.stringify(ad)
        && !watch && operations.length === 2, 'translation preserves both drafts');
    inspect('guided review');
    choose(lang);
    ui.allow.active = true;
    ui.protocol.text = '2';
    ui.confirm.emit('clicked');
    check(!ui.allow.active && ui.review.is_visible() && !watch, 'editing retires approval');
    click(ui.review);
    ui.allow.active = true;
    ui.manualJson.active = true;
    check(!ui.allow.active && ui.advertisement.is_visible() && !watch, 'mode change retires approval');
    ui.manualJson.active = false;
    ui.protocol.text = '3';
    click(ui.review);
    ui.allow.active = true;
    unix += 61;
    const limit = GLib.get_monotonic_time() + 2000000;
    while (!ui.review.is_visible() && GLib.get_monotonic_time() < limit) settle();
    check(ui.review.is_visible() && !ui.allow.active && ui.warning.label === lang.discovery.reviewExpired
        && !watch, 'expired preview must return to the draft without renewal');
    click(ui.review);
    ui.allow.active = true;
    unix += 61;
    click(ui.confirm);
    check(!watch && ui.review.is_visible() && !ui.allow.active, 'expiry before next tick must also block confirmation');
    check(ui.status.label === lang.discovery.blocked, 'expired approval must be explained');
    unix = now + 1;
    click(ui.review);
    choose(next);
    check(ui.status.label === next.discovery.idle, 'new review cannot retain a stale blocked status');
    choose(lang);
    check(!ui.allow.active && !ui.warning.visible, 'new approval required');
    ui.allow.active = true;
    click(ui.confirm);
    const generated = JSON.parse(watch.args[22]);
    check(generated.node_fingerprint === local && generated.issued_at === unix && generated.expires_at === unix + 123
        && generated.protocol.min === 3 && generated.protocol.max === 3 && !generated.required_capabilities.length
        && !generated.offered_capabilities.length && operations.length === 2, 'freshly reviewed local declaration');
    snapshots(1, [candidate]);
    check(shows(0,lang.discovery.newPin) && nearby().label === lang.pairing.pick, 'empty registry has no match');
    inspect('nearby');
    click(nearby());
    check(operations.length === 2 && !keys.rotate.is_sensitive(), 'selection cannot connect or rotate');
    const old = keys.controls;
    old.ca.text = '/tmp/client/ca.pem';
    old.pin.text = peer;
    snapshots(2, [candidate]);
    check(keys.controls === old && old.pin.text === peer, 'refresh must preserve explicit input');
    snapshots(3, []);
    snapshots(4, [candidate]);
    old.submit.emit('clicked');
    check(operations.length === 2 && !keys.controls.pin, 'retired selection cannot be approved');
    click(ui.keysButton);
    click(nearby());
    const form = keys.controls;
    check(!form.pin.text && !form.ca.text && !form.submit.sensitive, 'form state must not transfer');
    if (accepting) {
        form.role.selected = 1;
        form.cert.text = '/tmp/server/cert.pem';
        form.key.text = '/tmp/server/key.pem';
    } else form.ca.text = '/tmp/client/ca.pem';
    form.pin.text = code;
    check(!form.submit.sensitive && containsText(keys.page, lang.pairing.pinMismatch), 'wrong pin accepted or unexplained');
    form.pin.text = peer;
    choose(next);
    check(form === keys.controls && form.role.selected === Number(accepting)
        && form.role.selected_item.string === (accepting ? next.pairing.accept : next.pairing.connect)
        && form.submit.label === form.role.selected_item.string && form.pin.text === peer
        && (accepting ? form.key.text === '/tmp/server/key.pem' : form.ca.text === '/tmp/client/ca.pem')
        && operations.length === 2 && !watch.stops, 'language switch lost peer, role or paths');
    choose(lang);
    inspect('selection');
    check(keys.directory.get_width() >= 260, 'identity column must not collapse');
    check(form.submit.get_mapped() && form.submit.get_height() > 0, 'submit must remain visible');
    click(form.submit);
    const child = last();
    check(child.args[0] === (accepting ? 'accept-lan' : 'connect-lan'), 'wrong role');
    check(!ui.keysButton.sensitive, 'must retain ownership of pending prompt');
    if (accepting) child.emit({kind: 'ready', port: 4300, seconds: 60});
    click(ui.stopFromKeys);
    check(watch.stops === 1 && !child.aborts && !child.stops, 'explicit proof is independent');
    watch.closed(74);
    child.emit(proof);
    const review = keys.controls;
    check(!child.sent.length && !review.input.text && !review.submit.sensitive
        && containsText(keys.page, lang.discovery.unverified), 'no authentication or unattended approval during review');
    review.input.text = local;
    const prompt = keys.controller.state;
    choose(next);
    check(keys.controller.state === prompt && keys.controls === review && review.input.text === local
        && review.submit.label === next.pairing.approve && !child.sent.length
        && review.clock.label.endsWith(next.pairing.countdown.split('}')[1]), 'comparison must keep the same round');
    choose(lang);
    check(!review.submit.sensitive, 'wrong comparison code enabled');
    review.input.text = code;
    inspect('compare');
    click(review.submit);
    child.emit({kind: 'approval', signature, input: 'peer OTHER_SIGNATURE', remote_saved: null});
    review.submit.emit('clicked');
    check(child.sent.length === 1 && child.sent[0] === 'approve ' + code, 'old prompt replayed');
    const approve = keys.controls;
    check(!approve.input.text && !approve.submit.sensitive && containsText(keys.page, lang.discovery.unverified),
        'pending peer signature does not complete authentication');
    approve.input.text = signature;
    check(!approve.submit.sensitive, 'reflected signature accepted');
    approve.input.text = received;
    choose(next);
    check(keys.controls === approve && approve.input.text === received && child.sent.length === 1
        && approve.submit.label === next.pairing.save, 'switching language must not sign or submit');
    choose(lang);
    inspect('signature');
    click(approve.submit);
    check(child.sent[1] === 'peer ' + received && !keys.controls.cancel.visible, 'wrong approval');
    child.emit(receipt);
    child.eof();
    check(!ui.keysButton.sensitive && keys.controller.state.phase === 'draining', 'premature success');
    child.closed(0);
    check(keys.controller.state.phase === 'saved' && keys.message.visible, 'missing local receipt');
    choose(next);
    check(keys.message.label === next.pairing.saved, 'translate local receipt');
    choose(lang);
    check(!keys.init.visible, 'must not prompt initialization after saving');
    click(keys.refresh);
    last().finish({...book, revision: 1, peers: [record]});
    inspect('records');
    // The exact same selection now requires deliberate reconfirmation. A different
    // fingerprint may replace it only after an explicit choice of the old pin.
    click(ui.keysButton);
    ui.manualJson.active = true;
    click(ui.review);
    ui.allow.active = true;
    click(ui.confirm);
    check(watch.args[22] === JSON.stringify(ad), 'manual declaration remains byte exact with loaded keys');
    snapshots(1, [candidate]);
    check(shows(0,lang.discovery.pairedPin) && nearby().label === lang.discovery.inspect, 're-read saved fingerprint');
    click(nearby());
    const again = keys.controls;
    check(again.record.label === lang.discovery.pairedPin && !again.pin.text, 'record is not a pin source');
    again.ca.text = '/tmp/client/ca.pem';
    again.pin.text = peer;
    check(!again.submit.sensitive && !again.confirm.active, 'reconfirmation must be opt-in');
    again.confirm.active = true;
    click(again.submit);
    check(last().args.slice(-2).join(' ') === '--confirm-existing 1', 'wrong reviewed revision');
    click(keys.controls.cancel);
    last().closed(-1);
    click(ui.keysButton);
    snapshots(2, [{...candidate, claimed_node_fingerprint: code}]);
    check(shows(0,lang.discovery.newPin), 'same name and address cannot transfer the record');
    click(nearby());
    const replacement = keys.controls;
    check(!replacement.replace.active && !replacement.old.is_visible(), 'implicit replacement');
    replacement.replace.active = true;
    replacement.ca.text = '/tmp/client/ca.pem';
    replacement.pin.text = code;
    check(!replacement.submit.sensitive, 'no previous fingerprint');
    replacement.old.text = peer;
    click(replacement.submit);
    check(last().args.slice(-2).join(' ') === '--replace ' + peer, 'wrong replacement');
    last().emit({...proof, peer_node: code, revision: 1, replace: peer,
        input: 'replace OLD_PEER_PIN OTHER_CODE or decline'});
    click(keys.controls.cancel);
    check(last().sent.length === 0, 'cancelled replacement issued approval');
    last().closed(-1);
    click(ui.stopFromKeys);
    watch.closed(74);
    click(keys.controls.revocations[0]);
    const revoke = last();
    revoke.emit({kind: 'confirm_revoke', ...pins, revision: 1, permanent: true, input: 'revoke PEER_PIN or decline'});
    inspect('revoke');
    keys.controls.input.text = local;
    choose(next);
    check(keys.controls.submit.label === next.pairing.revoke && !keys.controls.submit.sensitive
        && !revoke.sent.length, 'switch must not authorize revocation');
    choose(lang);
    check(!keys.controls.submit.sensitive && !revoke.sent.length, 'wrong revocation target');
    keys.controls.input.text = peer;
    if (accepting) {
        click(keys.controls.submit);
        check(revoke.sent[0] === 'revoke ' + peer, 'wrong revocation decision');
    }
    ui.window.close();
    settle();
    check(!exits && revoke.aborts === Number(!accepting), 'close must wait for the right child');
    if (locale === 'ko_KR') {
        revoke.closed(74);
        settle();
        check(!exits && keys.controller.state.phase === 'unknown' && keys.load.is_sensitive(),
            'lost write receipt during close must stay visible');
        ui.window.close();
    } else if (accepting) revoke.finish({...book, revision: 2, peers: [{...record, state: 'revoked'}]});
    else revoke.closed(-1);
    settle();
    check(exits === 1, 'window close must follow physical exit');
    print('Desktop pairing passed ' + locale);
}
for (const lang of ['zh_CN', 'en_US', 'ko_KR', 'es_ES', 'ja_JP', 'zh_TW']) {
    exercise(lang, false, true);
    exercise(lang, lang !== 'en_US');
}
