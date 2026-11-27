import type { WsCodec, WsFrame } from "../types/ws.js";

export const JsonCodec: WsCodec = Object.freeze({
  decode(frame: WsFrame) {
    if (typeof frame !== "string") {
      throw new TypeError("JSON WebSocket messages must be text");
    }
    return JSON.parse(frame);
  },
  encode(message: unknown) {
    const encoded = JSON.stringify(message);
    if (encoded === undefined) {
      throw new TypeError("WebSocket reply is not JSON-serializable");
    }
    return encoded;
  },
});
