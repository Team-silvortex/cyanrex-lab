import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango';

// This badge describes a local record, independently of the unverified peer claim.
const labels = {
    unloaded: 'noRecords', mismatch: 'wrongIdentity', unavailable: 'unavailableClaim',
    expired: 'expiredClaim', fingerprintConflict: 'fingerprintConflict', ambiguous: 'ambiguousClaim',
    unpaired: 'newPin', active: 'pairedPin', needs_approval: 'pendingPin',
    rotated: 'retiredPin', revoked: 'revokedPin',
};

// Only explain a row the discovery controller has already rejected. This lookup
// never returns a usable route or changes which row the operator selected.
export function rejectionReason(discovery, {pin, instance, endpoint, expires}) {
    const now = discovery.activeTime;
    if (!Number.isFinite(now)) return 'unavailable';
    if (now >= expires) return 'expired';
    if (!endpoint) return 'unavailable';
    let seen = false, ambiguous = false;
    for (const other of discovery.state.candidates) {
        const sameName = other.instance === instance;
        const sameAddress = other.connection_hints.includes(endpoint);
        if (other.claimed_node_fingerprint === pin) {
            if (seen) return 'fingerprintConflict';
            seen = true;
        } else if (sameName && sameAddress) {
            return 'fingerprintConflict';
        } else if (sameName || sameAddress) {
            ambiguous = true;
        }
    }
    return ambiguous ? 'ambiguous' : 'unavailable';
}

export function recordBadge() {
    return new Gtk.Label({
        xalign: 0, halign: Gtk.Align.START, wrap: true, wrap_mode: Pango.WrapMode.WORD_CHAR,
        max_width_chars: 32,
    });
}

export function describeRecord(badge, match, t) {
    const {state, protocol, conflict} = match;
    const blocked = conflict || ['rotated', 'revoked', 'mismatch', 'fingerprintConflict', 'ambiguous', 'expired'].includes(state);
    const tone = blocked ? 'blocked' : state === 'active' ? 'known'
        : state === 'needs_approval' ? 'pending' : 'neutral';
    badge.css_classes = ['record', tone];
    const text = Object.hasOwn(labels, state) ? t[labels[state]] : t.unavailableClaim;
    badge.label = text + (conflict ? '\n' + t.protocolConflict.replace('{protocol}', String(protocol)) : '');
}
