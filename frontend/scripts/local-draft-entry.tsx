import { createRoot } from "react-dom/client";
import PersonalDraft from "../src/features/tasks/localDraft/PersonalDraft";

createRoot(document.getElementById("root")!).render(<PersonalDraft availability="file" />);
