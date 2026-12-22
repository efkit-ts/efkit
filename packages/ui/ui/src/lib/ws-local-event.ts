import type { WsEvent } from "../types/ws.js";
import { newWsId } from "./ws-id.js";

/** A client-local event, such as `connected` or `disconnected`. */
export function localWsEvent<T>(name: string, data: T): WsEvent<T> {
  return {
    specversion: "1.0",
    id: newWsId(),
    name,
    type: name,
    source: "ws",
    time: new Date().toISOString(),
    data,
  };
}
