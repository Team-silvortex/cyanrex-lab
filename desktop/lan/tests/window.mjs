// A real GTK window with in-memory callbacks only. Never import the production launcher.
import Gtk from 'gi://Gtk?version=4.0';
import GLib from 'gi://GLib';
import {createWindow} from '../window.mjs';
import {languages, resolveLanguage} from '../labels.mjs';

Gtk.init();
function check(ok, why) { if (!ok) throw new Error(why); }
const identity = ['--uid', '1000', '--gid', '1000', '--groups', '27,1000'];
const now = Math.floor(Date.now() / 1000);
const ad = {
    schema_version: 1, node_fingerprint: 'a'.repeat(64),
    authority_id: '8b075b0b-8118-4c37-9224-337ba22f40c6',
    protocol: {min: 1, max: 2}, offered_capabilities: ['task.read'], required_capabilities: [],
    issued_at: now - 1, expires_at: now + 150, hints: [{kind: 'direct', address: '10.23.0.1:4433'}],
};
const peer = (instance, octet) => ({
    verified: false, instance, claimed_node_fingerprint: 'b'.repeat(64),
    claimed_authority_id: ad.authority_id, negotiated_protocol: 2, compatible_capabilities: ['task.read'],
    connection_hints: ['10.23.0.' + octet + ':4433'], advertisement_expires_at: ad.expires_at,
});
const message = (phase, revision, candidates = null) => JSON.stringify({
    schema_version: 1, kind: 'unverified_lan_watch', snapshot_only: true, verified: false,
    name_ownership_verified: false, revision, phase, candidates,
    outcome: phase === 'withdrawn' ? 'withdrawn' : null, withdrawal_sent: phase === 'withdrawn',
});
function settle(ms = 50) {
    const loop = new GLib.MainLoop(null, false);
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { loop.quit(); return GLib.SOURCE_REMOVE; });
    loop.run();
}
const click = button => button.emit('clicked');
for (const locale of ['zh_CN', 'en_US', 'ko_KR', 'es_MX', 'ja_JP', 'zh_HK']) {
    let stops = 0, launches = 0, exits = 0, events;
    function launch(args, handlers) {
        check(args[0] === 'watch-lan' && args[22] === JSON.stringify(ad), 'unexpected worker options');
        events = handlers;
        launches++;
        return {stop() { stops++; }, abort() { throw new Error('unexpected abort'); }};
    }
    const ui = createWindow(identity, launch, ['fr_FR', locale], () => { exits++; });
    const lang = resolveLanguage(locale);
    const next = lang.code === 'ja' ? resolveLanguage('es') : resolveLanguage('ja');
    const choose = target => { ui.language.selected = languages.indexOf(target); };
    ui.window.present();
    settle();
    if (ARGV[0] === '--inspect' && locale === 'zh_CN') settle(1800);
    check(!launches, 'must stay offline on open');
    click(ui.review);
    check(!launches && ui.warning.visible, 'empty profile must be rejected');
    check(ui.review.label === lang.discovery.review && ui.warning.label === lang.discovery.badNetwork,
        'initial system language');
    choose(next);
    check(ui.warning.label === next.discovery.badNetwork && ui.window.title.includes(next.discovery.title)
        && ui.language.tooltip_text === next.discovery.language, 'switch warning and window');
    ui.network.text = 'enp3s0';
    ui.instance.text = 'studio';
    ui.host.text = 'studio-host';
    check(!ui.manualJson.active && ui.endpoint.is_visible() && !ui.advertisement.is_visible(),
        'start in the local form');
    click(ui.review);
    check(!launches && ui.warning.label === next.discovery.loadFirst, 'no implicit identity');
    ui.manualJson.active = true;
    check(!ui.warning.visible && !ui.endpoint.is_visible() && ui.advertisement.is_visible(),
        'JSON remains available without a local identity');
    ui.advertisement.buffer.text = JSON.stringify(ad);
    click(ui.review);
    check(!launches && ui.confirm.is_visible() && ui.summary.label.includes('10.23.0.1:4433'), 'check endpoint first');
    choose(lang);
    check(!ui.allow.active && ui.allow.label === lang.discovery.allow && ui.confirm.label === lang.discovery.confirm
        && ui.advertisement.buffer.text === JSON.stringify(ad) && ui.network.text === 'enp3s0',
        'switch must preserve the form without accepting the announcement');
    click(ui.confirm);
    check(!launches && !ui.confirm.is_sensitive(), 'double-clicking review cannot approve a run');
    ui.allow.active = true;
    if (ARGV[0] === '--inspect' && locale === 'zh_CN') settle(1800);
    click(ui.back);
    click(ui.confirm);
    check(!launches, 'abandoned confirmation started a run');
    click(ui.review);
    check(!ui.allow.active, 'editing even an identical form retires approval');
    ui.allow.active = true;
    click(ui.confirm);
    click(ui.confirm);
    check(launches === 1 && !ui.network.is_sensitive(), 'busy start/edits');
    check(ui.summary.is_visible() && !ui.advertisement.is_visible(), 'show reviewed endpoint during the run');
    events.line(message('active', 3, [peer('design-team', 2), peer('studio-north', 3)]));
    const first = ui.list.get_row_at_index(0);
    choose(next);
    check(ui.list.get_row_at_index(0) === first && first.get_child().get_last_child().label === next.pairing.pick
        && ui.stop.label === next.discovery.stop && launches === 1 && stops === 0, 'translate live discovery in place');
    choose(lang);
    settle();
    check(ui.list.get_row_at_index(1) && !ui.list.get_row_at_index(2), 'full replacement');
    if (ARGV[0] === '--inspect' && locale === 'zh_CN') settle(4000);
    events.line(message('active', 5, []));
    check(!ui.list.get_row_at_index(0), 'expiry');
    events.line(message('active', 6, [peer('workroom', 4)]));
    click(ui.stop);
    check(stops === 1 && !ui.list.get_row_at_index(0), 'stop clears observations');
    events.line(message('withdrawn', 8));
    check(!ui.network.is_sensitive(), 'terminal row is insufficient');
    events.closed(0);
    check(ui.network.is_sensitive(), 'new review allowed after exit');
    click(ui.review);
    check(!ui.allow.active && !ui.confirm.is_sensitive(), 'approval cannot transfer between runs');
    ui.allow.active = true;
    click(ui.confirm);
    check(launches === 2, 'second round must be explicit');
    ui.window.close();
    settle();
    check(!exits && stops === 2, 'close does not abandon a worker');
    events.closed(74);
    settle();
    check(exits === 1, 'finished close');
    print('GTK panel passed ' + locale);
}
