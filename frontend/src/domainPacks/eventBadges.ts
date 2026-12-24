import type { EngineEvent } from "../features/events/eventStream";
import { ebpfEventBadges } from "./ebpfEvents";

// Exact event names only. A renderer contributes text and tone, never markup or actions.
const providers = new Map([[ebpfEventBadges.type, ebpfEventBadges.render]]);

export function eventBadges(event: EngineEvent, t: (key: string) => string) {
  return providers.get(event.event_type)?.(event.payload, t) ?? [];
}
