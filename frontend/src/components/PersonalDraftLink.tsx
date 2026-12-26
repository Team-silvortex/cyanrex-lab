import { useI18n } from "../i18n/context";
import WorkspaceIcon from "./WorkspaceIcon";

/** Leave Next navigation and session state behind. The fragment carries only the interface language. */
export default function PersonalDraftLink({ login = false }: { login?: boolean }) {
  const { locale, t } = useI18n();
  return <a href={"/personal/draft.html#" + locale} target="_blank" rel="noopener noreferrer"
    data-testid="personal-entry" className={login ? "personal-entry" : "home-shortcut personal-entry"}>
    <span className="shortcut-icon"><WorkspaceIcon name="device" size={22} /></span>
    <span>
      <strong>{t("dashboard.personal")}</strong>
      <span className="meta">{login ? t("dashboard.personalLogin") : t("dashboard.personalHint")}</span>
    </span>
    <WorkspaceIcon name="arrow" size={18} />
  </a>;
}
