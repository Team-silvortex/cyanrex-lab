// Static content converters only. No page, compiler, runner or third-party code imports.
import { meetingMinutesConverter } from "./meetingMinutes";
import { releaseReviewConverter } from "./releaseReview";
import { ebpfLessonConverter } from "./ebpfTeaching";

export const converters = [meetingMinutesConverter, releaseReviewConverter, ebpfLessonConverter] as const;

// Reserve each built-in publisher's namespace, including future and retired formats.
const publishers = new Set(["cyanrex", "gewyvern", ...converters.map(item => item.name.split(".")[0])]);
export const isBuiltinName = (name: string) => publishers.has(name.split(".")[0]);
