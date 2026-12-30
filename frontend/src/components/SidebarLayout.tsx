import Head from "next/head";
import { useRouter } from "next/router";
import { type PropsWithChildren, useEffect, useMemo, useRef, useState } from "react";

import { getEngineUrl } from "../config/runtime";
import { navItems } from "../config/workspaceNavigation";
import { useUnreadEvents } from "../features/events/useUnreadEvents";
import { useI18n } from "../i18n/context";
import { logoutSession } from "../utils/authSession";
import { parseSafeRedirectPath } from "../utils/security";
import {
  canManageDeployment, filterNavItemsByRole, isRouteAllowed, normalizeAuthRole, type AuthRole,
} from "../utils/sidebarPermissions";
import Brand from "./Brand";
import WorkspaceSidebar, { type LogoutState } from "./WorkspaceSidebar";

type SidebarLayoutProps = PropsWithChildren<{ title: string }>;

export default function SidebarLayout(props: SidebarLayoutProps) {
  const router = useRouter();
  // Replacing a route or query starts a fresh workspace. In-page anchors must
  // keep the current editor, unsaved drafts and any pending sign-out mounted.
  const route = router.asPath.split("#", 1)[0];
  return <>
    <Head><title>{props.title}</title></Head>
    <WorkspaceFrame key={route} {...props} />
  </>;
}

function WorkspaceFrame({ title, children }: SidebarLayoutProps) {
  const { t } = useI18n();
  const router = useRouter();
  const engineUrl = useMemo(getEngineUrl, []);
  const currentLocation = useRef(router.asPath);
  currentLocation.current = router.asPath;
  const [role, setRole] = useState<AuthRole>(null);
  const [logout, setLogout] = useState<LogoutState>("idle");
  const logoutRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const check = async () => {
      try {
        const response = await fetch(`${engineUrl}/auth/me`, { credentials: "include", signal });
        const json = await response.json() as { authenticated?: boolean; role?: unknown };
        if (signal.aborted) return;
        if (json.authenticated) {
          setRole(normalizeAuthRole(json.role));
          return;
        }
      } catch {
        if (signal.aborted) return;
      }
      const next = encodeURIComponent(parseSafeRedirectPath(currentLocation.current || "/dashboard"));
      void router.replace(`/login?next=${next}`);
    };
    void check();
    return () => {
      controller.abort();
      logoutRequest.current?.abort();
      logoutRequest.current = null;
    };
  }, [engineUrl]);

  const allowed = isRouteAllowed(router.pathname, role);
  const ready = role !== null && allowed;
  const unread = useUnreadEvents(engineUrl, router.asPath, ready);
  useEffect(() => {
    if (role !== null && !allowed) void router.replace("/dashboard");
  }, [role, allowed, router]);

  const onLogout = async () => {
    if (logoutRequest.current) return;
    const controller = new AbortController();
    logoutRequest.current = controller;
    setLogout("pending");
    try {
      await logoutSession(engineUrl, controller.signal);
      if (!controller.signal.aborted) {
        await router.replace("/login");
        if (!controller.signal.aborted) setLogout("idle");
      }
    } catch {
      if (!controller.signal.aborted) setLogout("failed");
    } finally {
      if (logoutRequest.current === controller) logoutRequest.current = null;
    }
  };

  if (!ready) {
    return (
      <div className="app-shell">
        {allowed && <aside className="sidebar"><h1><Brand /></h1></aside>}
        <main className="content">
          <section className="panel"><p className="meta">{t("layout.checkingSession")}</p></section>
        </main>
      </div>
    );
  }

  return <>
    <a className="skip-link" href="#main-content">{t("layout.skipToContent")}</a>
    <div className="app-shell">
      <WorkspaceSidebar title={title} pathname={router.pathname} asPath={router.asPath}
        links={filterNavItemsByRole(navItems, role)} unread={unread}
        roleLabel={t(canManageDeployment(role) ? "layout.roleTeacher" : "layout.roleStudent")}
        logout={logout} onLogout={onLogout} />
      <main className="content" id="main-content" tabIndex={-1}>{children}</main>
    </div>
  </>;
}
