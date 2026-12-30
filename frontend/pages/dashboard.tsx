import Link from "next/link";
import SidebarLayout from "../src/components/SidebarLayout";
import PersonalEntries from "../src/components/PersonalDraftLink";
import WorkspaceIcon from "../src/components/WorkspaceIcon";
import { teachingViews } from "../src/domainPacks/teachingViews";
import { useI18n } from "../src/i18n/context";

const shortcuts = [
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
            <p id="draft-scope">{t("dashboard.subtitle")}</p>
            <div className="draft-actions">
              <Link href="/tasks/new" className="button-link button-primary" aria-describedby="draft-scope">
                <WorkspaceIcon name="plus" />{t("dashboard.create")}
              </Link>
              <Link href="/tasks/new#lese" className="button-link button-secondary" aria-describedby="guided-scope draft-scope">
                <WorkspaceIcon name="lese" />{t("draftAgent.name")}
              </Link>
              <span id="guided-scope" className="sr-only">{t("dashboard.guided")}</span>
            </div>
          </div>
        </section>
        <PersonalEntries />
        <section className="home-links" aria-labelledby="work-links">
          <h3 id="work-links">{t("dashboard.quickActions")}</h3>
          <div className="home-actions">
            {shortcuts.map(item => (
              <Link href={item.href} key={item.href} className="home-shortcut">
                <span className="shortcut-icon"><WorkspaceIcon name={item.icon} size={22} /></span>
                <span><strong>{t(item.title)}</strong><span className="meta">{t(item.hint)}</span></span>
                <WorkspaceIcon name="next" />
              </Link>
            ))}
          </div>
        </section>
      </div>
    </SidebarLayout>
  );
}
