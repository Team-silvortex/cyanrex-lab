import { createRoot } from "react-dom/client";
import StoredFiles from "../src/features/files/StoredFiles";
import FileLibrary from "../src/features/files/FileLibrary";
import { startPersonalPage } from "../src/features/personal/offline";

const root = createRoot(document.getElementById("root")!);
startPersonalPage("files", (availability, refreshBookmark) =>
  root.render(<FileLibrary Content={StoredFiles} availability={availability} refreshBookmark={refreshBookmark} />));
