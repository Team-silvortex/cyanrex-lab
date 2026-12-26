import { createIndexedStore } from "../../personal/indexedStore";
import { inspectSlot } from "./recovery";

export const indexedStore = createIndexedStore("cyanrex.personal-draft", inspectSlot);
