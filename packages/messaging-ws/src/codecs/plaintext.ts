import type { WsCodec, WsFrame } from "../types/ws.js";

export const PlaintextCodec: WsCodec = Object.freeze({
  decode(frame: WsFrame) {
    return frame;
  },
  encode(message: unknown) {
    if (typeof message !== "string" && !(message instanceof Uint8Array)) {
      throw new TypeError("Plaintext WebSocket replies must be text or bytes");
    }
    return message;
  },
});
