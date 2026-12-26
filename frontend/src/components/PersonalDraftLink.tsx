import { useI18n } from "../i18n/context";
import WorkspaceIcon from "./WorkspaceIcon";

/** Leave Next navigation and session state behind. The fragment carries only the interface language. */
export default function PersonalEntryLink({ login = false, files = false }: { login?: boolean; files?: boolean }) {
  const { locale, t } = useI18n();
  const label = files ? "dashboard.files" : "dashboard.personal";
  const hint = files ? "dashboard.filesHint" : "dashboard.personalHint";
  const intro = files ? "dashboard.filesLogin" : "dashboard.personalLogin";
  return <a href={(files ? "/personal/files.html#" : "/personal/draft.html#") + locale} target="_blank" rel="noopener noreferrer"
    data-testid={files ? "files-entry" : "personal-entry"} className={login ? "personal-entry" : "home-shortcut personal-entry"}>
    <span className="shortcut-icon"><WorkspaceIcon name={files ? "file" : "device"} size={22} /></span>
    <span>
      <strong>{t(label)}</strong>
      <span className="meta">{t(login ? intro : hint)}</span>
    </span>
    <WorkspaceIcon name="arrow" size={18} />
  </a>;
}
