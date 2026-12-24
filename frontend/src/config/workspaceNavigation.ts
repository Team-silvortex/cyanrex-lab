import { teachingViews } from "../domainPacks/teachingViews";
import type { NavItem } from "../utils/sidebarPermissions";

export const navItems: readonly NavItem[] = [
  { href: "/dashboard", key: "layout.nav.dashboard" },
  teachingViews.workbench,
  { href: "/tasks/new", key: "taskDraft.nav" },
  teachingViews.library,
  teachingViews.review,
  { href: "/helper", key: "layout.nav.helper" },
  {
    href: "/modules",
    key: "layout.nav.modules",
    allowedRoles: ["admin", "teacher"] as const,
  },
  { href: "/events", key: "layout.nav.events" },
  { href: "/settings", key: "layout.nav.settings", allowedRoles: ["admin", "teacher"] as const },
  { href: "/terminal", key: "layout.nav.terminal", allowedRoles: ["admin", "teacher"] as const },
  { href: "/account", key: "layout.nav.account" },
];
