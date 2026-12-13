import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango';
import {languages, resolveLanguage} from './labels.mjs';
import {Panel} from './panel.mjs';
import {createKeys} from './pair-view.mjs';
import {recordBadge, describeRecord, rejectionReason} from './record-view.mjs';
import {box, icon, textGroup} from './widgets.mjs';

const css = `
.lan { background: #f2f6f7; color: #18333b; font-size: 14px; }
.lan .mast { background: #133139; color: #ffffff; padding: 19px 26px; }
.lan .logo { background: #23474e; border-radius: 12px; color: #79e0d1; padding: 11px; }
.lan .brand { color: #90cfc9; font-size: 12px; font-weight: 600; letter-spacing: 1px; }
.lan .headline { color: #ffffff; font-size: 21px; font-weight: 700; }
.lan .status { font-weight: 600; font-size: 13px; border-radius: 20px; padding: 7px 15px;
               color: #daeaeb; background: #2a4a51; }
.lan .status.live { color: #134638; background: #99f1d6; }
.lan .status.alert { color: #6e340d; background: #ffdcab; }
.lan .body { padding: 22px; }
.lan .card { background: #ffffff; border: 1px solid #dce5e6; border-radius: 16px; padding: 20px; }
.lan .title { font-size: 17px; font-weight: 700; color: #18333b; }
.lan .field { font-weight: 600; color: #33505a; font-size: 13px; }
.lan .note { color: #536b73; font-size: 13px; }
.lan .danger { color: #a43b21; }
.lan .success { color: #116e64; }
.lan .mast button.action { min-height: 28px; font-size: 13px; }
.lan dropdown button { color: #145a52; background: #ebf5f4; border: none; }
.lan .count { color: #146656; background: #e6f5f1; padding: 3px 9px; border-radius: 15px; }
.lan .badge { color: #81521b; background: #fff1d8; border-radius: 6px; font-size: 12px; padding: 4px 9px; }
.lan .record { border-radius: 6px; font-size: 13px; font-weight: 600; padding: 4px 9px; }
.lan .record.known { color: #23567b; background: #e6f2fc; }
.lan .record.pending { color: #805017; background: #fff1d8; }
.lan .record.blocked { color: #933420; background: #ffede7; }
.lan .record.neutral { color: #475f68; background: #eef3f5; }
.lan .circle { background: #e9f6f4; color: #278579; border-radius: 48px; padding: 22px; }
.lan .caption { font-size: 16px; font-weight: 600; color: #214945; }
.lan entry, .lan spinbutton, .lan .editor { background: #f8fafb; color: #19353e;
    border: 1px solid #cbd8da; border-radius: 8px; box-shadow: none; }
.lan entry, .lan spinbutton { min-height: 35px; }
.lan textview, .lan textview text, .lan spinbutton text { background: transparent; color: #19353e; }
.lan entry:focus-within, .lan .editor:focus-within { border-color: #008772; }
.lan button.action { color: #17675e; background: #ebf5f4; border: none; box-shadow: none;
    text-shadow: none; border-radius: 9px; font-weight: 600; min-height: 34px; padding: 4px 14px; }
.lan button.primary { background: #116e64; color: white; }
.lan button.primary:hover { background: #0e5b52; }
.lan button.stop { color: #a43b21; background: #fff0e8; }
.lan button.stop:hover { background: #ffdfd0; }
.lan button.action:disabled { color: #65767a; background: #e8eeee; opacity: 0.76; }
.lan list, .lan list row { background: transparent; color: #18333b; padding: 0px; }
.lan list row { padding: 14px 0px; border-bottom: 1px solid #e0e9e9; }
.lan .mono { font-family: monospace; font-size: 13px; }
.lan .details { padding: 15px; border-radius: 10px; background: #f2f7f7; color: #264e55; }
.lan .address { font-size: 19px; font-weight: 700; color: #116e64; }
`;

let styled = false;
function installStyle() {
    if (styled) return;
    const provider = new Gtk.CssProvider();
    if (provider.load_from_string) provider.load_from_string(css);
    else provider.load_from_data(css);
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), provider,
        Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
    styled = true;
}

function showPeer(peer, protocol, unverified, choose, {label, button}) {
    const row = box(14, true);
    row.append(icon('computer-symbolic', 22, 'count'));
    const body = box(5);
    const name = box(8, true);
    name.append(label(peer.instance, 'field', {
        hexpand: true, ellipsize: Pango.EllipsizeMode.END, max_width_chars: 18, tooltip_text: peer.instance,
    }));
    name.append(label(protocol, 'note'));
    body.append(name);
    const hints = peer.connection_hints.join('  ·  ');
    body.append(label(hints, 'mono', {
        selectable: true, ellipsize: Pango.EllipsizeMode.END, max_width_chars: 26, tooltip_text: hints,
    }));
    body.append(label(peer.claimed_node_fingerprint, 'mono', {
        selectable: true, css_classes: ['mono', 'note'], ellipsize: Pango.EllipsizeMode.MIDDLE,
        max_width_chars: 24, tooltip_text: peer.claimed_node_fingerprint,
    }));
    const badge = recordBadge();
    const comparison = box(6, true);
    comparison.append(badge);
    comparison.append(label(unverified, 'badge', {wrap: true, valign: Gtk.Align.CENTER, max_width_chars: 18}));
    body.append(comparison);
    body.hexpand = true;
    row.append(body);
    const pair = button('', 'secondary');
    pair.hexpand = false;
    pair.valign = Gtk.Align.CENTER;
    pair.connect('clicked', () => { if (pair.sensitive) choose(peer); });
    row.append(pair);
    return {row, peer, badge, pair};
}

export function createWindow(identity, launch, locale, onExit, launchPair, unix = () => Date.now() / 1000,
    preference = null) {
    installStyle();
    const initial = resolveLanguage(locale);
    let {discovery: t, pairing: k} = initial;
    const captions = textGroup();
    const rows = textGroup();
    const {label, note, button, field, entry} = captions;
    const window = new Gtk.Window({
        title: t.title + ' · ' + t.desk, default_width: 1000, default_height: 706, css_classes: ['lan'],
    });
    const page = box(0);
    const mast = box(15, true);
    mast.add_css_class('mast');
    mast.append(icon('network-workgroup-symbolic', 26, 'logo'));
    const heading = box(2);
    heading.hexpand = true;
    heading.append(label(t.desk, 'brand'));
    const headline = label(t.title, 'headline');
    heading.append(headline);
    mast.append(heading);
    const status = label(t.idle, 'status', {
        valign: Gtk.Align.CENTER, wrap: true, max_width_chars: 23, justify: Gtk.Justification.CENTER,
    });
    mast.append(status);
    const stopFromKeys = button(() => t.stop, 'stop');
    const keysButton = button(k.keys, 'secondary');
    for (const control of [stopFromKeys, keysButton]) {
        control.hexpand = false;
        control.valign = Gtk.Align.CENTER;
        mast.append(control);
    }
    const language = Gtk.DropDown.new_from_strings(languages.map(item => item.name));
    language.valign = Gtk.Align.CENTER;
    language.selected = languages.indexOf(initial);
    mast.append(language);
    function describeLanguage() {
        language.tooltip_text = t.language;
        language.update_property([Gtk.AccessibleProperty.LABEL], [t.language]);
    }
    describeLanguage();
    page.append(mast);
    const content = box(18, true);
    content.add_css_class('body');
    content.vexpand = true;
    const pages = new Gtk.Stack({vexpand: true, hhomogeneous: false, vhomogeneous: false});
    pages.add_named(content, 'discovery');
    page.append(pages);
    window.set_child(page);

    const left = box(13);
    left.width_request = 392;
    left.hexpand = false;
    left.add_css_class('card');
    content.append(left);
    const localHeading = box(10, true);
    const title = label(t.local, 'title', {hexpand: true, wrap: true});
    const previewClock = label('', 'count', {visible: false, valign: Gtk.Align.CENTER});
    localHeading.append(title);
    localHeading.append(previewClock);
    left.append(localHeading);
    const fields = box(10);
    const form = new Gtk.ScrolledWindow({
        child: fields, vexpand: true, min_content_height: 200, hscrollbar_policy: Gtk.PolicyType.NEVER,
    });
    left.append(form);
    const top = box(12, true);
    top.homogeneous = true;
    fields.append(top);
    const network = entry(top, () => t.network, 'enp3s0');
    const duration = field(top, () => t.seconds, Gtk.SpinButton.new_with_range(4, 120, 1));
    duration.value = 60;
    duration.numeric = true;
    const pair = box(12, true);
    pair.homogeneous = true;
    fields.append(pair);
    const instance = entry(pair, () => t.instance, 'studio');
    const host = entry(pair, () => t.host, 'studio-host');
    const manualJson = captions.bind(new Gtk.CheckButton(), () => t.manualJson);
    fields.append(manualJson);
    const guided = box(10);
    fields.append(guided);
    const authorityId = entry(guided, () => t.authority + ' · UUID', 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx');
    const route = box(12, true);
    const endpoint = entry(route, () => t.endpoint, '10.23.0.1:4433', {width_chars: 20});
    const protocol = entry(route, () => t.protocol, '3', {
        text: '3', hexpand: false, width_chars: 6, input_purpose: Gtk.InputPurpose.DIGITS,
    });
    guided.append(route);
    const identityHint = note('');
    guided.append(identityHint);
    const manual = box(10);
    manual.visible = false;
    manual.vexpand = true;
    fields.append(manual);
    const advertisement = new Gtk.TextView({
        wrap_mode: Gtk.WrapMode.CHAR, monospace: true, top_margin: 8, bottom_margin: 8,
        left_margin: 9, right_margin: 9, accepts_tab: false,
    });
    const editor = new Gtk.ScrolledWindow({
        vexpand: true, min_content_height: 90, child: advertisement, css_classes: ['editor'],
        hscrollbar_policy: Gtk.PolicyType.NEVER,
    });
    field(manual, () => t.ad, editor);
    manual.append(note(() => t.hint));

    const detail = box(12);
    detail.vexpand = true;
    detail.visible = false;
    const profile = box(7);
    profile.add_css_class('details');
    const summary = label('', 'address', {selectable: true});
    const source = label('', 'field');
    const names = label('', 'note', {wrap: true, wrap_mode: Pango.WrapMode.CHAR, max_width_chars: 30});
    profile.append(summary);
    profile.append(source);
    profile.append(names);
    detail.append(profile);
    const literal = Pango.AttrList.new();
    literal.insert(Pango.attr_insert_hyphens_new(false));
    const claim = () => label('', 'mono', {
        wrap: true, wrap_mode: Pango.WrapMode.CHAR, max_width_chars: 32, selectable: true, attributes: literal,
    });
    const authority = field(detail, () => t.authority, claim());
    const fingerprint = field(detail, () => t.fingerprint, claim());
    const disclose = note(() => t.disclose);
    detail.append(disclose);
    const allow = captions.bind(new Gtk.CheckButton(), () => t.allow);
    detail.append(allow);
    left.append(detail);
    const warning = note('');
    warning.add_css_class('danger');
    warning.visible = false;
    left.append(warning);
    const review = button(() => t.review, 'primary');
    const stop = button(() => t.stop, 'stop');
    const actions = box(10, true);
    const confirm = button(() => t.confirm, 'primary');
    confirm.sensitive = false;
    allow.connect('toggled', () => { confirm.sensitive = allow.active; });
    const back = button(() => t.edit, 'secondary');
    actions.homogeneous = true;
    actions.append(confirm);
    actions.append(back);
    left.append(actions);
    left.append(review);
    left.append(stop);
    left.append(label(() => t.settings, 'note', {xalign: 0.5}));

    const right = box(15);
    right.add_css_class('card');
    right.hexpand = true;
    content.append(right);
    const line = box(10, true);
    line.append(label(() => t.peers, 'title'));
    const count = label('0', 'count');
    line.append(count);
    const unverified = label(() => t.unverified, 'badge', {hexpand: true, halign: Gtk.Align.END});
    line.append(unverified);
    right.append(line);
    const recordSource = note('');
    right.append(recordSource);
    const empty = box(12);
    empty.valign = Gtk.Align.CENTER;
    empty.vexpand = true;
    empty.halign = Gtk.Align.CENTER;
    empty.append(icon('network-wireless-signal-excellent-symbolic', 38, 'circle'));
    const caption = label(t.inactive, 'caption', {xalign: 0.5});
    const message = note(t.offline);
    message.justify = Gtk.Justification.CENTER;
    message.xalign = 0.5;
    empty.append(caption);
    empty.append(message);
    right.append(empty);
    const list = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE});
    const scroll = new Gtk.ScrolledWindow({
        child: list, vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER, min_content_height: 150,
    });
    right.append(scroll);
    right.append(new Gtk.Separator());
    right.append(note(() => t.inert));

    let ticket = null, closing = false, disposed = false;
    let describeRun = null;
    let warningText = null;
    function warn(text) {
        warningText = text;
        warning.label = text ? text() : '';
        warning.visible = !!text;
        identityHint.visible = !text || !!keys?.controller.pin;
    }
    const clock = () => GLib.get_monotonic_time() / 1000;
    let keys, viewingKeys = false;
    const panel = new Panel(identity, launch, render, unix, clock, () => keys.controller.pin);
    const displayed = [];
    let nextExpiry = Infinity, lastCheck = null;

    // A registry read or local write can complete between two discovery events.
    // Update only the labels and buttons so a pending form keeps its input and focus.
    function refreshRecords() {
        nextExpiry = Infinity;
        recordSource.visible = displayed.length > 0;
        if (!displayed.length) return;
        const controller = keys.controller;
        const source = controller.recordSource(panel.announcedPin);
        recordSource.label = source === 'loaded' ? t.recordSource.replace('{revision}', String(controller.book.revision))
            : source === 'mismatch' ? k.mismatch : t.readRecords;
        lastCheck = panel.activeTime;
        for (const {peer, badge, pair} of displayed) {
            const route = panel.proposal(peer);
            const expires = peer.advertisement_expires_at;
            if (lastCheck !== null && expires > lastCheck) nextExpiry = Math.min(nextExpiry, expires);
            const match = route ? controller.recognize(route) : {state: rejectionReason(panel, {
                pin: peer.claimed_node_fingerprint, instance: peer.instance, expires,
                endpoint: peer.connection_hints.length === 1 ? peer.connection_hints[0] : null,
            })};
            describeRecord(badge, match, t);
            const inspect = ['active', 'needs_approval', 'rotated', 'revoked', 'mismatch'].includes(match.state);
            pair.sensitive = !!route && (inspect || ['unloaded', 'unpaired'].includes(match.state));
            pair.label = inspect ? t.inspect : k.pick;
        }
    }
    let closingWrite = false;
    function navigation() {
        if (closingWrite && !keys.controller.busy) {
            closingWrite = false;
            if (keys.controller.state.phase === 'unknown') {
                closing = false;
                page.sensitive = true;
            }
        }
        keysButton.label = viewingKeys ? k.back : k.keys;
        identityHint.label = keys?.controller.pin ? t.localHint : t.loadFirst;
        keysButton.sensitive = !closing && !keys?.controller.busy;
        headline.label = viewingKeys ? k.keys : t.title;
        status.label = (viewingKeys && panel.state.phase !== 'active' ? k.discovery + ' · ' : '') + statusText;
        stopFromKeys.visible = viewingKeys && panel.busy;
        stopFromKeys.sensitive = stop.sensitive && !closing;
        refreshRecords();
        if (closing && !panel.busy && !keys?.controller.busy && !disposed) window.close();
    }
    let statusText = t.idle;
    keys = createKeys({identity, launch: launchPair, discovery: panel, language: initial, clock,
        changed: navigation, preference});
    pages.add_named(keys.page, 'keys');
    function navigate(selected = null) {
        if (closing || keys.controller.busy) return;
        if (viewingKeys) {
            if (!keys.leave()) return;
        } else {
            abandon();
            warn(null);
            keys.enter(selected);
        }
        viewingKeys = !viewingKeys;
        pages.visible_child_name = viewingKeys ? 'keys' : 'discovery';
        navigation();
    }
    keysButton.connect('clicked', () => navigate());
    stopFromKeys.connect('clicked', () => panel.stop());
    function choose(peer) {
        if (viewingKeys || closing) return;
        const selected = panel.select(peer);
        if (selected) navigate(selected);
        else {
            warn(() => k.expired);
        }
    }
    function describeStatus(phase) {
        const error = ['failed', 'conflict', 'expired', 'reviewExpired', 'invalid', 'identity', 'unavailable'].includes(phase);
        title.label = ticket ? t.checking : t.local;
        statusText = error && !['failed', 'conflict'].includes(phase) ? t.blocked : t[phase];
        status.css_classes = error ? ['status', 'alert'] : panel.busy ? ['status', 'live'] : ['status'];
        caption.label = phase === 'active' ? t.listening : phase === 'idle' ? t.inactive : statusText;
        message.label = ({
            idle: t.offline, withdrawn: t.sent, active: t.passive, conflict: t.busyName,
            failed: t.unknown, invalid: t.invalid, unavailable: t.unavailable, identity: t.identity,
            expired: t.expired, reviewExpired: t.reviewExpired, probing: t.passive, starting: t.passive,
        })[phase] ?? t.wait;
        navigation();
    }
    function render({phase, candidates}) {
        const busy = panel.busy;
        fields.sensitive = !busy;
        form.visible = !ticket && !busy;
        if (!ticket) previewClock.visible = false;
        review.visible = !ticket && !busy;
        stop.visible = busy;
        stop.sensitive = ['starting', 'probing', 'active'].includes(phase);
        actions.visible = disclose.visible = allow.visible = !!ticket;
        if (!ticket) allow.active = false;
        detail.visible = !!ticket || busy;
        if (!detail.visible) describeRun = null;
        rows.clear();
        displayed.length = 0;
        while (list.get_first_child()) list.remove(list.get_first_child());
        for (const peer of candidates) {
            const protocol = () => t.protocol + ' ' + peer.negotiated_protocol;
            const view = showPeer(peer, protocol, () => t.unverified, choose, rows);
            displayed.push(view);
            list.append(view.row);
        }
        count.label = String(candidates.length);
        scroll.visible = candidates.length > 0;
        empty.visible = !scroll.visible;
        keys.sync();
        describeStatus(phase);
    }

    function abandon() {
        if (!ticket) return;
        ticket = null;
        panel.discard();
        render(panel.state);
    }
    function updatePreview() {
        if (!ticket?.guided) return;
        const seconds = panel.reviewSeconds(ticket);
        if (seconds === null) {
            abandon();
            warn(() => t.reviewExpired);
            return;
        }
        const text = k.countdown.replace('{seconds}', String(seconds));
        if (previewClock.label !== text) previewClock.label = text;
        previewClock.visible = true;
    }
    manualJson.connect('toggled', () => {
        abandon();
        warn(null);
        manual.visible = manualJson.active;
        guided.visible = !manualJson.active;
    });
    for (const input of [network, instance, host, duration, authorityId, endpoint, protocol, advertisement.buffer]) {
        input.connect('changed', () => {
            abandon();
            warn(null);
        });
    }
    review.connect('clicked', () => {
        if (ticket || panel.busy || closing || viewingKeys) return;
        duration.update();
        try {
            const declaration = manualJson.active ? {advertisement: advertisement.buffer.text}
                : {profile: {authority: authorityId.text, endpoint: endpoint.text, protocol: protocol.text}};
            ticket = panel.review({
                network: network.text, instance: instance.text, host: host.text, duration: duration.value,
                ...declaration,
            });
        } catch (error) {
            const key = error.message === 'network' ? 'badNetwork' : error.message;
            warn(() => Object.hasOwn(t, key) ? t[key] : t.invalid);
            return;
        }
        warn(null);
        summary.label = ticket.endpoint;
        const {network: iface, duration: seconds, instance: nodeName, host: hostname, protocol: version} = ticket;
        describeRun = () => {
            source.label = iface + '   ·   ' + t.seconds + '   ' + seconds;
            names.label = t.instance + '   ' + nodeName + '\n' + t.host + '   ' + hostname
                + '\n' + t.protocol + '   ' + version;
        };
        describeRun();
        authority.label = ticket.authority;
        fingerprint.label = ticket.fingerprint;
        render(panel.state);
        updatePreview();
        if (ticket) back.grab_focus();
    });
    back.connect('clicked', abandon);
    confirm.connect('clicked', () => {
        if (!ticket || !allow.active || panel.busy || closing || viewingKeys) return;
        const approved = ticket;
        ticket = null;
        panel.confirm(approved);
    });
    stop.connect('clicked', () => panel.stop());
    language.connect('notify::selected', () => {
        const next = languages[language.selected];
        if (!next || closing || disposed) return;
        t = next.discovery;
        k = next.pairing;
        window.title = t.title + ' · ' + t.desk;
        describeLanguage();
        captions.refresh();
        rows.refresh();
        describeRun?.();
        updatePreview();
        if (warningText) warn(warningText);
        keys.translate(next);
        describeStatus(panel.state.phase);
    });
    const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
        panel.tick();
        if (displayed.length) {
            const now = panel.activeTime;
            if (now === null || lastCheck === null) {
                if (now !== lastCheck) refreshRecords();
            } else if (now >= nextExpiry || now < lastCheck) refreshRecords();
            lastCheck = now;
        }
        updatePreview();
        keys.controller.tick();
        keys.sync();
        return GLib.SOURCE_CONTINUE;
    });
    window.connect('close-request', () => {
        closing = true;
        if (panel.busy || keys.controller.busy) {
            closingWrite = keys.controller.busy;
            page.sensitive = false;
            keys.controller.cancel();
            panel.stop();
            return true;
        }
        if (!disposed) {
            disposed = true;
            GLib.source_remove(timer);
            panel.discard();
            onExit();
        }
        return false;
    });
    render(panel.state);
    // Install navigation, timers and close handling before starting either local read.
    keys.startup(navigate);
    return {window, network, instance, host, advertisement, review, allow, confirm, back, warning, summary, stop, list,
        recordSource, unverified,
        manualJson, authorityId, endpoint, protocol, fingerprint, previewClock, status, keysButton, keys, stopFromKeys, language};
}
