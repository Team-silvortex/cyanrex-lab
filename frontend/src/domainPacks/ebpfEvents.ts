type SafetyTone = "ok" | "warn";

export const ebpfEventBadges = { type: "ebpf.detached", render: detachBadges };

function detachBadges(payload: Record<string, unknown>, t: (key: string) => string) {
  const badges: Array<{ text: string; tone: SafetyTone }> = [];
  const clean = typeof payload.clean === "boolean" ? payload.clean : undefined;
  if (clean === true) {
    badges.push({ text: t("events.detachClean"), tone: "ok" });
  } else if (clean === false) {
    badges.push({ text: t("events.detachWithRisk"), tone: "warn" });
  }

  const notes = Array.isArray(payload.safety_notes)
    ? payload.safety_notes.filter((item): item is string => typeof item === "string")
    : [];

  for (const note of notes) {
    badges.push({
      text: mapSafetyNoteToLabel(note, t),
      tone: "warn",
    });
  }

  return badges;
}

function mapSafetyNoteToLabel(
  note: string,
  t: (key: string) => string,
): string {
  if (note.includes("still exists after detach")) return t("events.residualPinPath");
  if (note.includes("still tracked in attachment set")) return t("events.attachmentTrackingResidue");
  if (note.includes("detach all requested but")) return t("events.detachAllIncomplete");
  return note;
}
