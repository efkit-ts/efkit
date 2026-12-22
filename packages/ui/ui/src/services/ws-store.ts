import { Context } from "effect";
import type { WritableStore } from "../types/store.js";
import type { WsState } from "../types/ws.js";

/** The WebSocket client's state store, provided in the page Layer for hooks to follow. */
export class WsStore extends Context.Service<WsStore, WritableStore<WsState>>()(
  "efkit/ui/WsStore",
) {}
