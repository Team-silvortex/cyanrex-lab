import { startPersonalPage, type PersonalPage } from "../../personal/offline";

export const startOfflineDraft = (render: PersonalPage) => startPersonalPage("draft", render);
