import { teachingViews } from "../domainPacks/teachingViews";
import type { NavItem } from "../utils/sidebarPermissions";
import type { IconName } from "../components/WorkspaceIcon";

export type WorkspaceLink = NavItem & { icon: IconName; divider?: boolean; badge?: "unread"; alias?: string };

export const navItems: readonly WorkspaceLink[] = [
  { href: "/dashboard", key: "layout.nav.dashboard", icon: "home", alias: "/" },
  { href: "/tasks/new", key: "taskDraft.nav", icon: "draft" },
  { href: "/events", key: "layout.nav.events", icon: "events", badge: "unread" },
  { ...teachingViews.library, icon: "book", divider: true },
  { ...teachingViews.workbench, icon: "experiment" },
  { ...teachingViews.review, icon: "class" },
  { href: "/helper", key: "layout.nav.helper", icon: "help", divider: true },
  {
    href: "/modules",
    key: "layout.nav.modules",
    icon: "modules",
    allowedRoles: ["admin", "teacher"] as const,
  },
  { href: "/settings", key: "layout.nav.settings", icon: "settings", allowedRoles: ["admin", "teacher"] as const },
  { href: "/terminal", key: "layout.nav.terminal", icon: "terminal", allowedRoles: ["admin", "teacher"] as const },
  { href: "/account", key: "layout.nav.account", icon: "account" },
];
