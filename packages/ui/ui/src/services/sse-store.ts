import { Context } from "effect";
import type { SseStatus } from "../types/sse.js";
import type { WritableStore } from "../types/store.js";

/** The connection status store that the runtime hooks follow. */
export class SseStore extends Context.Service<SseStore, WritableStore<SseStatus>>()(
  "efkit/ui/SseStore",
) {}
