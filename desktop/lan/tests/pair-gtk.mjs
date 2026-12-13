import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

export function check(ok, why) {
    if (!ok) throw new Error(why);
}

// The test borrows only the current process identity. It never looks up an account
// or changes groups to satisfy a worker. The real panel requires explicit arguments.
export function processIdentity() {
    const [ok, bytes] = GLib.file_get_contents('/proc/self/status');
    check(ok, 'missing process identity');
    const lines = new TextDecoder().decode(bytes).split('\n');
    function ids(label) {
        const line = lines.find(s => s.startsWith(label + ':'));
        check(line, 'missing process identity field');
        return line.slice(label.length + 1).trim().split(/\s+/).filter(Boolean).map(Number);
    }
    const uid = ids('Uid'), gid = ids('Gid'), groups = ids('Groups').sort((a, b) => a - b);
    for (const values of [uid, gid])
        check(values.length === 4 && values.every(v => v > 0 && v === values[0]), 'non-root user required');
    check(new Set(groups).size === groups.length, 'requires unmodified Linux group IDs');
    return ['--uid', String(uid[0]), '--gid', String(gid[0]), '--groups', groups.join(',') || 'none'];
}

export function waitFor(done, why) {
    if (done()) return;
    const loop = new GLib.MainLoop(null, false);
    const limit = GLib.get_monotonic_time() + 15000000;
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 10, () => {
        if (!done() && GLib.get_monotonic_time() < limit) return GLib.SOURCE_CONTINUE;
        loop.quit();
        return GLib.SOURCE_REMOVE;
    });
    loop.run();
    check(done(), why);
}

export function click(button, name = 'control') {
    check(button?.is_visible() && button.is_sensitive(), name + ' unavailable');
    button.grab_focus();
    button.emit('clicked');
}

export function containsText(widget, text) {
    if (!widget.visible) return false;
    if (widget instanceof Gtk.Label && widget.label === text) return true;
    for (let w = widget.get_first_child(); w; w = w.get_next_sibling())
        if (containsText(w, text)) return true;
    return false;
}
