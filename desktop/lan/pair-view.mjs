import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango';
import {PairPanel} from './pair-panel.mjs';
import {box, icon, textGroup} from './widgets.mjs';

function literal(value, width = 48) {
    const attrs = Pango.AttrList.new();
    attrs.insert(Pango.attr_insert_hyphens_new(false));
    return new Gtk.Label({label: value, xalign: 0, css_classes: ['mono'], wrap: true, wrap_mode: Pango.WrapMode.CHAR,
        max_width_chars: width, attributes: attrs, selectable: true});
}

function pairEntry(entry, parent, title, placeholder, length = 4097) {
    return entry(parent, title, placeholder, {width_chars: 10, max_length: length,
        input_hints: Gtk.InputHints.NO_SPELLCHECK});
}

function columns(parent, ...children) {
    const row = box(10, true);
    row.homogeneous = true;
    children.forEach(child => row.append(child));
    parent.append(row);
}

function card(parent, width, footer = null) {
    const frame = box(12);
    frame.add_css_class('card');
    frame.width_request = width;
    frame.hexpand = !width;
    const surface = box(11);
    const scroll = new Gtk.ScrolledWindow({child: surface, propagate_natural_width: false,
        hscrollbar_policy: Gtk.PolicyType.NEVER, vexpand: true});
    frame.append(scroll);
    if (footer) frame.append(footer);
    parent.append(frame);
    return surface;
}

export function createKeys({identity, launch, discovery, language, clock, changed}) {
    let {discovery: t, pairing: k} = language;
    const sidebar = textGroup();
    const details = textGroup();
    const {label, note, button, field} = details;
    const page = box(18, true);
    page.add_css_class('body');
    page.vexpand = true;
    const footer = box(8);
    const left = card(page, 356);
    const right = card(page, 0, footer);
    const controller = new PairPanel(identity, launch, discovery, state => {
        if (['saved','confirmed_existing','interrupted','cancelled','timeout','unknown'].includes(state.phase))
            choice = null;
        render();
    }, clock);
    let choice = null, creating = null, stale = false, existing = false;
    const header = box(9, true);
    header.append(icon('dialog-password-symbolic', 20, 'count'));
    header.append(sidebar.label(() => k.local, 'title'));
    left.append(header);
    const directory = pairEntry(sidebar.entry, left, () => k.directory, '/home/…/node');
    const load = sidebar.button(() => k.load, 'primary');
    const create = sidebar.button(() => k.create, 'secondary');
    columns(left, load, create);
    const info = box(10);
    info.add_css_class('details');
    const fingerprint = sidebar.field(info, () => k.fingerprint, literal('', 32));
    const revision = sidebar.label(() => controller.book ? k.revision + '  ' + controller.book.revision : '', 'field');
    info.append(revision);
    left.append(info);
    const refresh = sidebar.button(() => k.refresh, 'primary');
    const init = sidebar.button(() => k.init, 'secondary');
    left.append(refresh);
    left.append(init);
    const rotate = sidebar.button(() => k.rotate, 'stop');
    left.append(rotate);
    const pause = sidebar.note(() => k.pause);
    left.append(pause);
    let feedbackKey = null;
    const message = sidebar.note(() => feedbackKey ? k[feedbackKey] : '');
    left.append(message);
    const spacer = box(0);
    spacer.vexpand = true;
    left.append(spacer);
    left.append(new Gtk.Separator());
    left.append(sidebar.note(() => k.localOnly));
    const view = {page, directory, load, create, init, refresh, rotate, controller, controls: {}, message,
        enter, leave, sync, translate};
    const busy = () => controller.busy || !!creating;

    function check(text) {
        const result = new Gtk.CheckButton();
        result.set_child(label(text, 'field', {wrap: true, max_width_chars: 44}));
        return result;
    }

    function translate(next) {
        t = next.discovery;
        k = next.pairing;
        sidebar.refresh();
        details.refresh();
        view.controls.translateRole?.();
        sync();
    }

    function enter(selected = null) {
        if (busy()) return;
        choice = selected;
        stale = !!choice && !discovery.current(choice);
        render();
    }

    function leave() {
        if (controller.busy) return false;
        creating = choice = null;
        render();
        return true;
    }

    function feedback(key, error = true) {
        feedbackKey = key;
        message.label = key ? k[key] : '';
        message.visible = !!key;
        message.css_classes = error ? ['note','danger'] : ['note','success'];
    }

    const countdown = () => k.countdown.replace('{seconds}', String(controller.secondsLeft));

    // Watch refreshes must not reset an unchanged review or steal text input.
    function sync() {
        if (view.controls.clock) view.controls.clock.label = countdown();
        rotate.sensitive = !busy() && !discovery.busy;
        pause.visible = rotate.visible && discovery.busy;
        if (choice && !stale && !controller.busy && !discovery.current(choice)) {
            stale = true;
            if (!creating) render();
        }
    }

    function action(parent, key, title, cls, callback) {
        const owner = view.controls;
        const widget = button(title, cls);
        owner[key] = widget;
        widget.connect('clicked', () => {
            if (view.controls === owner && widget.sensitive && widget.visible) callback();
        });
        if (parent) parent.append(widget);
        return widget;
    }

    function startCreation(mode) {
        if (busy()) return;
        if (mode === 'init' ? !controller.pin || controller.book : !!controller.pin) return;
        if (!directory.text) return feedback('invalid');
        creating = mode;
        render();
    }

    function creation() {
        const initBook = creating === 'init';
        const title = () => initBook ? k.init : k.create;
        const dir = directory.text;
        right.append(label(title, 'title'));
        right.append(note(() => initBook ? k.newRegistry : k.newIdentity));
        right.append(literal(dir));
        if (initBook) field(right, () => k.fingerprint, literal(controller.pin));
        const allow = check(() => k.optIn);
        view.controls.allow = allow;
        right.append(allow);
        const cancel = action(null, 'cancel', () => k.cancel, 'secondary', () => { creating = null; render(); });
        const submit = action(null, 'submit', title, 'primary', () => {
            if (!allow.active || directory.text !== dir || controller.busy) return;
            creating = null;
            if (!(initBook ? controller.registry(true) : controller.open(dir, true))) {
                render();
                if (controller.state.phase !== 'unavailable') feedback('invalid');
            }
        });
        submit.sensitive = false;
        allow.connect('toggled', () => { submit.sensitive = allow.active; });
        columns(footer, cancel, submit);
        cancel.grab_focus();
    }

    function records() {
        const book = controller.book;
        const line = box(8, true);
        line.append(label(() => k.records, 'title'));
        if (book) line.append(label(String(book.peers.length), 'count'));
        right.append(line);
        if (!book?.peers.length) {
            const intro = box(12);
            intro.valign = Gtk.Align.CENTER;
            intro.vexpand = true;
            intro.halign = Gtk.Align.CENTER;
            intro.append(icon(book ? 'network-workgroup-symbolic' : 'dialog-password-symbolic', 32, 'circle'));
            intro.append(label(() => book ? k.empty : k.start, 'caption', {xalign: 0.5}));
            const help = note(() => book ? k.how : k.setup);
            help.justify = Gtk.Justification.CENTER;
            intro.append(help);
            right.append(intro);
            return;
        }
        view.controls.revocations = [];
        for (const peer of book.peers) {
            const row = box(8);
            row.add_css_class('details');
            const title = box(10, true);
            title.append(label(() => k[peer.state], peer.state === 'active' ? 'count' : 'badge'));
            title.append(label(() => t.protocol + ' ' + peer.protocol, 'note', {hexpand: true}));
            if (['active','needs_approval'].includes(peer.state)) {
                const revoke = action(title, 'revoke', () => k.revoke, 'stop', () => {
                    if (book === controller.book && !busy()) controller.manage(peer.node_fingerprint);
                });
                revoke.hexpand = false;
                view.controls.revocations.push(revoke);
            }
            row.append(title);
            row.append(literal(peer.node_fingerprint));
            if (peer.successor) field(row, () => k.next, literal(peer.successor));
            right.append(row);
        }
    }

    function summary(peer, protocol) {
        const block = box(7);
        block.add_css_class('details');
        block.append(label(() => t.protocol + ' ' + protocol, 'field'));
        field(block, () => k.peer, literal(peer));
        right.append(block);
        return block;
    }

    function selection() {
        const selected = choice;
        const c = view.controls;
        const line = box(10, true);
        line.append(label(() => k.selection, 'title', {hexpand: true}));
        action(line, 'dismiss', () => k.dismiss, 'secondary', () => enter()).hexpand = false;
        right.append(line);
        if (stale) return right.append(note(() => k.expired));
        const block = summary(selected.pin, selected.protocol);
        const address = box(8, true);
        address.append(label(() => t.unverified, 'badge', {valign: Gtk.Align.CENTER}));
        const route = literal(selected.instance + '  ·  ' + selected.endpoint + '  ·  ' + selected.network);
        route.hexpand = true;
        route.wrap_mode = Pango.WrapMode.WORD_CHAR;
        address.append(route);
        block.prepend(address);
        if (controller.pin && controller.pin !== selected.local) return right.append(note(() => k.mismatch));
        if (!controller.book) return right.append(note(() => k.setup));
        const prior = controller.book.peers.find(p => p.node_fingerprint === selected.pin);
        if (prior && (['revoked','rotated'].includes(prior.state) || prior.protocol > selected.protocol
            || (prior.state === 'active' && prior.protocol !== selected.protocol)))
            return right.append(note(() => k.blocked));
        const role = Gtk.DropDown.new_from_strings([k.connect, k.accept]);
        c.role = role;
        const roles = box(10, true);
        roles.append(role);
        roles.append(note(() => k.role));
        right.append(roles);
        const client = box(8), server = box(8);
        c.ca = pairEntry(details.entry, client, () => k.ca, '/…/ca.pem');
        server.append(label(() => k.listening + '  ' + selected.listen, 'field'));
        const certificate = box(0), keyFile = box(0);
        c.cert = pairEntry(details.entry, certificate, () => k.cert, '/…/server.pem');
        c.key = pairEntry(details.entry, keyFile, () => k.key, '/…/server.key');
        columns(server, certificate, keyFile);
        right.append(client);
        right.append(server);
        c.pin = pairEntry(details.entry, right, () => k.checkPin, '', 256);
        if (prior?.state === 'active') {
            c.confirm = check(() => k.confirmExisting);
            right.append(c.confirm);
        } else if (!prior && controller.book.peers.some(p => ['active','needs_approval'].includes(p.state))) {
            c.replace = check(() => k.replace);
            right.append(c.replace);
            const prev = box(4);
            c.old = pairEntry(details.entry, prev, () => k.old, '', 256);
            prev.visible = false;
            right.append(prev);
            c.replace.connect('toggled', () => {
                prev.visible = c.replace.active;
                c.old.text = '';
                update();
            });
        }
        const issue = note('');
        issue.add_css_class('danger');
        footer.append(issue);
        const submit = action(footer, 'submit', () => k.connect, 'primary', () => {
            existing = !!c.confirm?.active;
            if (!controller.pair(selected, {role: role.selected === 1 ? 'accept-lan' : 'connect-lan',
                pin: c.pin.text, ca: c.ca.text, cert: c.cert.text, key: c.key.text,
                replace: c.replace?.active ? c.old.text : '', confirm: existing})) {
                sync();
                if (view.controls === c) feedback('invalid');
            }
        });
        function update() {
            const accept = role.selected === 1;
            client.visible = !accept;
            server.visible = accept;
            submit.label = accept ? k.accept : k.connect;
            const route = (accept ? selected.listen : selected.endpoint).split(':')[1];
            const unavailable = Number(route) < 1024 || (accept && !selected.acceptsPairing);
            issue.label = unavailable ? k.badRoute : k.pinMismatch;
            issue.visible = unavailable || (c.pin.text.length >= 64 && c.pin.text !== selected.pin);
            submit.sensitive = c.pin.text === selected.pin && (!c.confirm || c.confirm.active)
                && (!c.replace?.active || /^[0-9a-f]{64}$/.test(c.old.text))
                && !unavailable && (accept ? !!c.cert.text && !!c.key.text : !!c.ca.text);
        }
        c.translateRole = () => {
            const selectedRole = role.selected;
            // Do not notify the form of the new model's temporary default role.
            role.freeze_notify();
            try {
                role.model = Gtk.StringList.new([k.connect, k.accept]);
                role.selected = selectedRole;
            } finally {
                role.thaw_notify();
            }
            update();
        };
        role.connect('notify::selected', update);
        for (const widget of [c.ca,c.cert,c.key,c.pin,c.old]) widget?.connect('changed', update);
        c.confirm?.connect('toggled', update);
        update();
    }

    function pending(state) {
        const {phase, row} = state;
        const c = view.controls;
        const header = box(8, true);
        header.append(label(() => k[phase], 'title', {wrap: true, hexpand: true}));
        right.append(header);
        const cancel = action(null, 'cancel', () => phase === 'review' ? k.decline : k.cancel, 'secondary',
            () => controller.cancel());
        cancel.visible = controller.cancellable;
        if (!['review','approval','confirm_rotation','confirm_revoke'].includes(phase)) {
            if (choice) right.append(note(() => k.wait));
            if (phase === 'ready') right.append(literal(choice.listen));
            footer.append(cancel);
            return;
        }
        c.clock = label(countdown(), 'count');
        header.append(c.clock);
        let expected, prompt, title;
        if (phase === 'review') {
            const block = summary(row.peer_node, row.protocol);
            if (row.replace) field(block, () => k.old, literal(row.replace));
            if (row.confirm_existing) right.append(note(() => k.confirmExisting));
            right.append(note(() => k.compare));
            field(right, () => k.code, literal(row.comparison_code));
            expected = row.comparison_code;
            prompt = () => k.pasteCode;
            title = () => k.approve;
        } else if (phase === 'approval') {
            summary(choice.pin, choice.protocol);
            right.append(note(() => k.share));
            field(right, () => k.signature, literal(row.signature));
            prompt = () => k.pasteSig;
            title = () => existing ? k.verify : k.save;
        } else {
            const local = phase === 'confirm_rotation';
            expected = local ? row.local_node : row.peer_node;
            c.notice = note(() => local
                ? k.rotateNotice.replace('{count}', String(row.active_peers_requiring_approval))
                : k.revokeNotice);
            right.append(c.notice);
            field(right, () => local ? k.fingerprint : k.peer, literal(expected));
            prompt = () => k.typePin;
            title = () => local ? k.rotate : k.revoke;
        }
        c.input = pairEntry(details.entry, right, prompt, '', 256);
        const alert = note(() => k.checkAgain);
        alert.visible = false;
        alert.add_css_class('danger');
        footer.append(alert);
        const submit = action(null, 'submit', title, phase.startsWith('confirm_') ? 'stop' : 'primary',
            () => controller.respond(state, c.input.text));
        submit.sensitive = false;
        c.input.connect('changed', () => {
            submit.sensitive = expected ? c.input.text === expected
                : /^[0-9a-f]{128}$/.test(c.input.text) && c.input.text !== row.signature;
            alert.visible = c.input.text.length >= (expected ? 64 : 128) && !submit.sensitive;
        });
        columns(footer, cancel, submit);
        cancel.grab_focus();
    }

    function render() {
        const {phase} = controller.state;
        const locked = busy();
        directory.sensitive = load.sensitive = !locked;
        create.visible = !controller.pin;
        create.sensitive = !locked && phase !== 'unknown';
        info.visible = refresh.visible = !!controller.pin;
        refresh.sensitive = init.sensitive = !locked;
        init.visible = controller.canInitialize || creating === 'init';
        rotate.visible = !!controller.book;
        rotate.sensitive = !locked && !discovery.busy;
        pause.visible = rotate.visible && discovery.busy;
        fingerprint.label = controller.pin ?? '';
        fingerprint.select_region(0, 0);
        revision.visible = !!controller.book;
        const status = ({rotated:'rotationDone',revoked:'revokeDone'})[phase] ?? phase;
        const ok = ['saved','confirmed_existing','revoked','rotated','cancelled'].includes(phase);
        feedback(locked || ['idle','identity','registry'].includes(phase) ? null : status, !ok);
        sidebar.refresh();
        details.clear();
        view.controls = {};
        while (right.get_first_child()) right.remove(right.get_first_child());
        while (footer.get_first_child()) footer.remove(footer.get_first_child());
        right.get_parent().get_vadjustment().value = 0;
        if (creating) creation();
        else if (controller.busy) pending(controller.state);
        else if (choice) selection();
        else records();
        footer.visible = !!footer.get_first_child();
        changed();
    }

    directory.connect('changed', () => {
        if (controller.busy) return;
        creating = null;
        controller.reset();
    });
    load.connect('clicked', () => {
        if (!busy() && !controller.open(directory.text) && controller.state.phase !== 'unavailable') feedback('invalid');
    });
    create.connect('clicked', () => startCreation('create'));
    init.connect('clicked', () => startCreation('init'));
    refresh.connect('clicked', () => { if (!busy()) controller.registry(); });
    rotate.connect('clicked', () => { if (!busy()) controller.manage(); });
    render();
    return view;
}
