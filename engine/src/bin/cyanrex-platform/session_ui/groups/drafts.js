// Only the active unlock owns these drafts. Keep refresh and re-entry consistent:
// a change of sender or readers needs a new review, never an implicit acknowledgement.
export function reconcileComposer(draft, previousAudience, room) {
  const lost = draft.speaker && !room.mandates.some(g => g.to === room.me && g.mandate === draft.speaker);
  if (lost) draft.speaker = "";
  const changed = draft.composer && previousAudience !== room.audience;
  if (draft.composer && (lost || changed)) draft.review = true;
  if (changed) return "audienceChanged";
  if (lost) return "delegateChanged";
}

export function settleComposer(draft, operation, committed) {
  if (!draft.hold || draft.hold !== operation) return;
  delete draft.hold;
  if (committed) Object.assign(draft, { composer: "", speaker: "", review: false });
  else draft.review = true;
}

// Only the personal message travels between views. Never carry a file, an
// invitation field or another member's content, even within the same group.
export function composeCache() {
  const byGroup = new Map();
  return Object.freeze({
    remember(room, draft) {
      if (!room) return;
      const { group, me, audience } = room;
      const { composer, speaker, review, hold } = draft;
      if (composer) byGroup.set(group, { me, audience, composer, speaker, review, hold });
      else byGroup.delete(group);
    },
    take(room) {
      const saved = byGroup.get(room.group);
      byGroup.delete(room.group);
      if (!saved || saved.me !== room.me) return {};
      const { composer, speaker = "", hold, review, audience } = saved;
      const draft = { composer, speaker, review: !!review };
      if (hold) draft.hold = hold;
      reconcileComposer(draft, audience, room);
      return draft;
    },
    settle(operation, committed) {
      for (const [group, draft] of byGroup) {
        if (!draft.hold || draft.hold !== operation) continue;
        if (committed) byGroup.delete(group);
        else settleComposer(draft, operation, false);
      }
    },
    prune(groups) {
      for (const [group, saved] of byGroup) {
        if (!groups.some(g => g.group === group && g.term === saved.me)) byGroup.delete(group);
      }
    },
    clear() { byGroup.clear(); },
  });
}
