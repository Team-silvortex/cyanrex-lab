import Gtk from 'gi://Gtk?version=4.0';

export const box = (spacing, horizontal = false) => new Gtk.Box({
    orientation: horizontal ? Gtk.Orientation.HORIZONTAL : Gtk.Orientation.VERTICAL, spacing,
});
export const icon = (name, size, cls) => new Gtk.Image({
    icon_name: name, pixel_size: size, css_classes: [cls], halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER,
});

// Plain strings are literal values. Only local functions can register translated labels.
// Each group lives as long as its widgets. Re-reading it never replaces an input or prompt.
export function textGroup() {
    const updates = [];
    function bind(widget, text) {
        if (typeof text === 'function') {
            const update = () => { widget.label = text(); };
            updates.push(update);
            update();
        } else widget.label = text;
        return widget;
    }
    const label = (text, cls, extra = {}) => bind(new Gtk.Label({
        xalign: 0, css_classes: [cls], ...extra,
    }), text);
    const note = text => label(text, 'note', {wrap: true, max_width_chars: 38});
    const button = (text, cls) => bind(new Gtk.Button({
        css_classes: ['action', cls], hexpand: true,
    }), text);
    function field(parent, name, widget) {
        const stack = box(6);
        const title = label(name, 'field', {wrap: true});
        title.set_mnemonic_widget(widget);
        stack.append(title);
        stack.append(widget);
        parent.append(stack);
        return widget;
    }
    function entry(parent, title, placeholder, options = {}) {
        return field(parent, title, new Gtk.Entry({
            placeholder_text: placeholder, hexpand: true, width_chars: 9, max_length: 128, ...options,
        }));
    }
    return {label, note, button, field, entry, bind,
        refresh() { for (const update of updates) update(); },
        clear() { updates.length = 0; },
    };
}
