import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango';
import {labels} from './labels.mjs';
import {Panel} from './panel.mjs';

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
.lan .count { color: #146656; background: #e6f5f1; padding: 3px 9px; border-radius: 15px; }
.lan .badge { color: #81521b; background: #fff1d8; border-radius: 6px; font-size: 12px; padding: 4px 9px; }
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

const box = (spacing, horizontal = false) => new Gtk.Box({
    orientation: horizontal ? Gtk.Orientation.HORIZONTAL : Gtk.Orientation.VERTICAL, spacing,
});
const label = (text, cls, extra = {}) => new Gtk.Label({
    label: text, xalign: 0, css_classes: [cls], ...extra,
});
const note = text => label(text, 'note', {wrap: true, max_width_chars: 38});
const button = (text, cls) => new Gtk.Button({
    label: text, css_classes: ['action', cls], hexpand: true,
});
const icon = (name, size, cls) => new Gtk.Image({
    icon_name: name, pixel_size: size, css_classes: [cls], halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER,
});
function field(parent, name, widget) {
    const stack = box(6);
    const title = label(name, 'field');
    title.set_mnemonic_widget(widget);
    stack.append(title);
    stack.append(widget);
    parent.append(stack);
    return widget;
}
function entry(parent, title, placeholder) {
    return field(parent, title, new Gtk.Entry({
        placeholder_text: placeholder, hexpand: true, width_chars: 9, max_length: 128,
    }));
}

function showPeer(peer, text) {
    const row = box(14, true);
    row.append(icon('computer-symbolic', 22, 'count'));
    const body = box(5);
    const name = box(8, true);
    name.append(label(peer.instance, 'field', {
        hexpand: true, ellipsize: Pango.EllipsizeMode.END, max_width_chars: 18, tooltip_text: peer.instance,
    }));
    name.append(label(text.protocol + ' ' + peer.negotiated_protocol, 'note'));
    body.append(name);
    const hints = peer.connection_hints.join('  ·  ');
    body.append(label(hints, 'mono', {
        selectable: true, ellipsize: Pango.EllipsizeMode.END, max_width_chars: 26, tooltip_text: hints,
    }));
    body.append(label(peer.claimed_node_fingerprint, 'mono', {
        selectable: true, css_classes: ['mono', 'note'], ellipsize: Pango.EllipsizeMode.MIDDLE,
        max_width_chars: 24, tooltip_text: peer.claimed_node_fingerprint,
    }));
    row.append(body);
    return row;
}

export function createWindow(identity, launch, locale, onExit) {
    installStyle();
    const t = labels(locale);
    const window = new Gtk.Window({
        title: t.title + ' · ' + t.desk, default_width: 960, default_height: 660, css_classes: ['lan'],
    });
    const page = box(0);
    const mast = box(15, true);
    mast.add_css_class('mast');
    mast.append(icon('network-workgroup-symbolic', 26, 'logo'));
    const heading = box(2);
    heading.hexpand = true;
    heading.append(label(t.desk, 'brand'));
    heading.append(label(t.title, 'headline'));
    mast.append(heading);
    const status = label(t.idle, 'status', {valign: Gtk.Align.CENTER});
    mast.append(status);
    page.append(mast);
    const content = box(18, true);
    content.add_css_class('body');
    content.vexpand = true;
    page.append(content);
    window.set_child(page);

    const left = box(13);
    left.width_request = 392;
    left.hexpand = false;
    left.add_css_class('card');
    content.append(left);
    const title = label(t.local, 'title');
    left.append(title);
    const fields = box(12);
    fields.vexpand = true;
    left.append(fields);
    const top = box(12, true);
    top.homogeneous = true;
    fields.append(top);
    const network = entry(top, t.network, 'enp3s0');
    const duration = field(top, t.seconds, Gtk.SpinButton.new_with_range(4, 120, 1));
    duration.value = 60;
    duration.numeric = true;
    const pair = box(12, true);
    pair.homogeneous = true;
    fields.append(pair);
    const instance = entry(pair, t.instance, 'studio');
    const host = entry(pair, t.host, 'studio-host');
    const advertisement = new Gtk.TextView({
        wrap_mode: Gtk.WrapMode.CHAR, monospace: true, top_margin: 8, bottom_margin: 8,
        left_margin: 9, right_margin: 9, accepts_tab: false,
    });
    const editor = new Gtk.ScrolledWindow({
        vexpand: true, min_content_height: 90, child: advertisement, css_classes: ['editor'],
        hscrollbar_policy: Gtk.PolicyType.NEVER,
    });
    field(fields, t.ad, editor);
    fields.append(note(t.hint));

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
    const authority = field(detail, t.authority, claim());
    const fingerprint = field(detail, t.fingerprint, claim());
    const disclose = note(t.disclose);
    detail.append(disclose);
    const allow = new Gtk.CheckButton({label: t.allow});
    detail.append(allow);
    left.append(detail);
    const warning = note('');
    warning.add_css_class('danger');
    warning.visible = false;
    left.append(warning);
    const review = button(t.review, 'primary');
    const stop = button(t.stop, 'stop');
    const actions = box(10, true);
    const confirm = button(t.confirm, 'primary');
    confirm.sensitive = false;
    allow.connect('toggled', () => { confirm.sensitive = allow.active; });
    const back = button(t.edit, 'secondary');
    actions.homogeneous = true;
    actions.append(confirm);
    actions.append(back);
    left.append(actions);
    left.append(review);
    left.append(stop);
    left.append(label(t.settings, 'note', {xalign: 0.5}));

    const right = box(15);
    right.add_css_class('card');
    right.hexpand = true;
    content.append(right);
    const line = box(10, true);
    line.append(label(t.peers, 'title'));
    const count = label('0', 'count');
    line.append(count);
    line.append(label(t.unverified, 'badge', {hexpand: true, halign: Gtk.Align.END}));
    right.append(line);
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
    right.append(note(t.inert));

    let ticket = null, closing = false, disposed = false;
    const panel = new Panel(identity, launch, render, () => Date.now() / 1000,
        () => GLib.get_monotonic_time() / 1000);
    function render({phase, candidates}) {
        const busy = panel.busy;
        const error = ['failed', 'conflict', 'expired', 'invalid', 'identity', 'unavailable'].includes(phase);
        fields.sensitive = !busy;
        fields.visible = !ticket && !busy;
        review.visible = !ticket && !busy;
        stop.visible = busy;
        stop.sensitive = ['starting', 'probing', 'active'].includes(phase);
        actions.visible = disclose.visible = allow.visible = !!ticket;
        if (!ticket) allow.active = false;
        detail.visible = !!ticket || busy;
        title.label = ticket ? t.checking : t.local;
        status.label = error && !['failed', 'conflict'].includes(phase) ? t.blocked : t[phase];
        status.css_classes = error ? ['status', 'alert'] : busy ? ['status', 'live'] : ['status'];
        while (list.get_first_child()) list.remove(list.get_first_child());
        for (const peer of candidates) list.append(showPeer(peer, t));
        count.label = String(candidates.length);
        scroll.visible = candidates.length > 0;
        empty.visible = !scroll.visible;
        caption.label = phase === 'active' ? t.listening : phase === 'idle' ? t.inactive : status.label;
        message.label = ({
            idle: t.offline, withdrawn: t.sent, active: t.passive, conflict: t.busyName,
            failed: t.unknown, invalid: t.invalid, unavailable: t.unavailable, identity: t.identity,
            expired: t.expired, probing: t.passive, starting: t.passive,
        })[phase] ?? t.wait;
        if (closing && !busy) window.close();
    }

    function abandon() {
        if (!ticket) return;
        ticket = null;
        panel.discard();
        render(panel.state);
    }
    for (const input of [network, instance, host, duration, advertisement.buffer]) {
        input.connect('changed', () => {
            abandon();
            warning.visible = false;
        });
    }
    review.connect('clicked', () => {
        if (ticket || panel.busy || closing) return;
        duration.update();
        try {
            ticket = panel.review({
                network: network.text, instance: instance.text, host: host.text, duration: duration.value,
                advertisement: advertisement.buffer.text,
            });
        } catch (error) {
            warning.label = error.message === 'network' ? t.badNetwork : t[error.message] ?? t.invalid;
            warning.visible = true;
            return;
        }
        warning.visible = false;
        summary.label = ticket.endpoint;
        source.label = ticket.network + '   ·   ' + t.seconds + '   ' + ticket.duration;
        names.label = t.instance + '   ' + ticket.instance + '\n' + t.host + '   ' + ticket.host;
        authority.label = ticket.authority;
        fingerprint.label = ticket.fingerprint;
        render(panel.state);
        back.grab_focus();
    });
    back.connect('clicked', abandon);
    confirm.connect('clicked', () => {
        if (!ticket || !allow.active || panel.busy || closing) return;
        const approved = ticket;
        ticket = null;
        panel.confirm(approved);
    });
    stop.connect('clicked', () => panel.stop());
    const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
        panel.tick();
        return GLib.SOURCE_CONTINUE;
    });
    window.connect('close-request', () => {
        closing = true;
        if (panel.busy) {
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
    return {window, network, instance, host, advertisement, review, allow, confirm, back, warning, summary, stop, list};
}
