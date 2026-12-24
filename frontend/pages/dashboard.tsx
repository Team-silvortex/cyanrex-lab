import Link from "next/link";
import SidebarLayout from "../src/components/SidebarLayout";
import WorkspaceIcon from "../src/components/WorkspaceIcon";
import { teachingViews } from "../src/domainPacks/teachingViews";
import { useI18n } from "../src/i18n/context";

const shortcuts = [
  { href: "/tasks/new#lese", icon: "lese", title: "draftAgent.name", hint: "dashboard.guided" },
  { href: "/events", icon: "events", title: "layout.nav.events", hint: "dashboard.events" },
  { href: teachingViews.library.href, icon: "book", title: teachingViews.library.key, hint: "dashboard.learn" },
] as const;

export default function DashboardPage() {
  const { t } = useI18n();
  return (
    <SidebarLayout title={t("dashboard.title")}>
      <div className="workspace-home">
        <h2>{t("dashboard.title")}</h2>
        <section className="home-start" aria-labelledby="start-title">
          <div>
            <h3 id="start-title">{t("dashboard.start")}</h3>
            <p>{t("dashboard.subtitle")}</p>
            <Link href="/tasks/new" className="button-link button-primary">
              <WorkspaceIcon name="plus" />{t("dashboard.create")}
            </Link>
          </div>
        </section>
        <section className="home-links" aria-labelledby="work-links">
          <h3 id="work-links">{t("dashboard.quickActions")}</h3>
          {shortcuts.map(({ href, icon, title, hint }) => (
            <Link href={href} key={href} className="home-shortcut">
              <span className="shortcut-icon"><WorkspaceIcon name={icon} size={22} /></span>
              <span><strong>{t(title)}</strong><span className="meta">{t(hint)}</span></span>
              <WorkspaceIcon name="next" />
            </Link>
          ))}
        </section>
      </div>
    </SidebarLayout>
  );
}
