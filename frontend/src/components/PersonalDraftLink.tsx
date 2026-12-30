import { useI18n } from "../i18n/context";
import WorkspaceIcon from "./WorkspaceIcon";

/** Leave Next navigation and session state behind. The fragment carries only the interface language. */
function PersonalEntryLink({ login, files = false }: { login: boolean; files?: boolean }) {
  const { locale, t } = useI18n();
  const label = files ? "dashboard.files" : "dashboard.personal";
  const hint = files ? "dashboard.filesHint" : "dashboard.personalHint";
  const intro = files ? "dashboard.filesLogin" : "dashboard.personalLogin";
  return <a href={(files ? "/personal/files.html#" : "/personal/draft.html#") + locale} target="_blank" rel="noopener noreferrer"
    aria-describedby="personal-note" data-testid={files ? "files-entry" : "personal-entry"} className="home-shortcut personal-entry">
    <span className="shortcut-icon"><WorkspaceIcon name={files ? "file" : "device"} size={22} /></span>
    <span>
      <strong>{t(label)}</strong>
      <span className="meta">{t(login ? intro : hint)}</span>
    </span>
    <WorkspaceIcon name="arrow" size={18} />
  </a>;
}

export default function PersonalEntries({ login = false }: { login?: boolean }) {
  const { t } = useI18n();
  const Heading = login ? "p" : "h3";
  return <section className="personal-entries" aria-labelledby="personal-heading">
    <div className="personal-heading">
      <Heading id="personal-heading">{t("dashboard.localArea")}</Heading>
      <span className="meta" id="personal-note">{t("dashboard.localNotice")}</span>
    </div>
    <div className="home-actions">
      <PersonalEntryLink login={login} />
      <PersonalEntryLink login={login} files />
    </div>
  </section>;
}
