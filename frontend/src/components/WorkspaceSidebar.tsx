import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { WorkspaceLink } from "../config/workspaceNavigation";
import { useI18n } from "../i18n/context";
import Brand from "./Brand";
import LanguageSwitcher from "./LanguageSwitcher";
import WorkspaceIcon from "./WorkspaceIcon";

export type LogoutState = "idle" | "pending" | "failed";

type Props = {
  title: string;
  pathname: string;
  asPath: string;
  links: readonly WorkspaceLink[];
  roleLabel: string;
  unread: { count: number; unavailable: boolean };
  logout: LogoutState;
  onLogout: () => void;
};

export default function WorkspaceSidebar({ title, pathname, asPath, links, roleLabel, unread, logout, onLogout }: Props) {
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuBody = useRef<HTMLDivElement>(null);
  useEffect(() => { setMenuOpen(false); }, [asPath]);

  useEffect(() => {
    const compact = window.matchMedia("(max-width: 980px)");
    const closeOnDesktop = () => { if (!compact.matches) setMenuOpen(false); };
    compact.addEventListener("change", closeOnDesktop);
    return () => compact.removeEventListener("change", closeOnDesktop);
  }, []);

  const dismissMenu = () => {
    setMenuOpen(false);
    menuButton.current?.focus({ preventScroll: true });
  };

  // A browser may blur a hidden control before or after the media query event.
  // Transfer only that control's focus. A reader in the page stays in the page.
  const restoreHiddenFocus = (from: HTMLElement) => {
    const button = menuButton.current, body = menuBody.current;
    if (!from.isConnected || !button || !body) return;
    if (from === button && !button.getClientRects().length) {
      const link = body.querySelector<HTMLAnchorElement>('a[aria-current="page"]') ?? body.querySelector("a");
      link?.focus();
    } else if (body.contains(from) && !body.getClientRects().length) {
      button.focus({ preventScroll: true });
    }
  };

  return (
    /* On short screens Firefox adds the scrolling wrapper (aside or sidebar-body) to the
        Tab order. Leave the stops to the controls, which also scroll their wrapper into view. */
    <aside className={`sidebar${menuOpen ? " menu-open" : ""}`} tabIndex={-1}
      onKeyDown={event => {
        if (event.key === "Escape" && menuOpen) dismissMenu();
      }}
      onBlur={event => {
        if (!event.relatedTarget) restoreHiddenFocus(event.target);
        // Tab follows the document. Only explicit dismissal returns to the toggle.
        if (menuOpen && event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
          setMenuOpen(false);
        }
      }}>
      <h1><Brand /></h1>
      <span className="mobile-page-title">{title}</span>
      <button type="button" className="menu-toggle button-secondary" ref={menuButton}
        aria-label={t("layout.menu")} aria-expanded={menuOpen} aria-controls="workspace-navigation"
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setMenuOpen(open => !open);
        }}>
        <WorkspaceIcon name={menuOpen ? "close" : "menu"} />
        {t("layout.menu")}
      </button>
      {menuOpen && <div aria-hidden="true" className="menu-shade" onClick={dismissMenu} />}
      <div className="sidebar-body" id="workspace-navigation" ref={menuBody} tabIndex={-1}>
        <nav className="nav-list" aria-label={t("layout.navigation")}>
          {links.map((item) => {
            const active = pathname === item.href
              || asPath.startsWith(`${item.href}/`)
              || pathname === item.alias;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={active ? "nav-link active" : "nav-link"}
                data-divider={item.divider || undefined}
                aria-current={active ? "page" : undefined}
                onClick={() => { if (menuOpen) dismissMenu(); }}
              >
                <WorkspaceIcon name={item.icon} /><span>{t(item.key)}</span>
                {item.badge === "unread" && (unread.count > 0 || unread.unavailable) && (
                  <span className="nav-badge" title={unread.unavailable ? t("events.unreadUnavailable") : undefined}
                    aria-label={unread.unavailable ? t("events.unreadUnavailable") : undefined}>
                    {unread.unavailable ? "?" : unread.count > 99 ? "99+" : unread.count}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-footer">
          <p className="meta" data-testid="workspace-role">{roleLabel}</p>
          <LanguageSwitcher />
          <button type="button" className="button-secondary" onClick={onLogout} disabled={logout === "pending"}>
            <WorkspaceIcon name="logout" size={16} />
            {t(logout === "pending" ? "layout.loggingOut" : "layout.logout")}
          </button>
          {logout === "failed" && <p className="error" role="alert">{t("layout.logoutFailed")}</p>}
        </div>
      </div>
    </aside>
  );
}
