import { createRoot } from "react-dom/client";
import FileLibrary from "../src/features/files/FileLibrary";

const available = window.isSecureContext && globalThis.crypto?.subtle;
createRoot(document.getElementById("root")!).render(<FileLibrary availability={available ? "file" : "unsupported"} />);
