import type { LabAttempt } from "../features/learning/models";

/** Static shell contributions only. The host retains route authorization and CSRF policy. */
export const teachingViews = {
  workbench: { href: "/ebpf", key: "layout.nav.ebpf" },
  library: { href: "/learn", key: "layout.nav.learn" },
  review: { href: "/teaching", key: "layout.nav.teaching", allowedRoles: ["admin", "teacher"] },
} as const;

export function labEditorUrl(labId: string): string {
  return teachingViews.workbench.href + "?lab=" + encodeURIComponent(labId);
}

export function courseEditorUrl(slug: string): string | undefined {
  const lab = /^labs\/(\d{2}-[a-z0-9-]+)$/.exec(slug);
  return lab ? labEditorUrl(lab[1]) : undefined;
}

export function attemptEditorUrl(attempt: Pick<LabAttempt, "id" | "lab_id">): string {
  return labEditorUrl(attempt.lab_id) + "&attempt=" + encodeURIComponent(attempt.id);
}
