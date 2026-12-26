import { createRoot } from "react-dom/client";
import PersonalDraft from "../src/features/tasks/localDraft/PersonalDraft";
import { startOfflineDraft } from "../src/features/tasks/localDraft/offline";

const root = createRoot(document.getElementById("root")!);
if (location.protocol === "file:") root.render(<PersonalDraft availability="file" />);
else startOfflineDraft((availability, refreshBookmark) =>
  root.render(<PersonalDraft availability={availability} refreshBookmark={refreshBookmark} />));
