import { CloudEventCodec } from "@efkit/events";
import type { WsCodec } from "../src/index.js";

/** A WebSocket client of the tests, and the binary codec its binary endpoints serve. */
export const wsClient = {
  /** One CloudEvents frame, as a client sends it: `type` is `com.efkit.ws.<event>`. */
  frame: (event: string, data: unknown = {}, type = `com.efkit.ws.${event}`) =>
    JSON.stringify({
      specversion: "1.0",
      id: "frame-1",
      source: "client:test",
      type,
      time: "2026-12-09T08:42:00.000Z",
      data,
    }),

  /** The CloudEvents envelope the server replied with. */
  envelopeOf: (message: MessageEvent) =>
    CloudEventCodec.decode(
      typeof message.data === "string" ? message.data : new Uint8Array(message.data as ArrayBuffer),
    ),

  connect: async (url: string): Promise<WebSocket> => {
    const socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    return socket;
  },

  receive: (socket: WebSocket): Promise<MessageEvent> =>
    new Promise((resolve) => socket.addEventListener("message", resolve, { once: true })),

  closed: (socket: WebSocket): Promise<CloseEvent> =>
    new Promise((resolve) => socket.addEventListener("close", resolve, { once: true })),

  binaryCodec: {
    decode(frame) {
      if (!(frame instanceof Uint8Array)) {
        throw new TypeError("Expected binary");
      }
      return JSON.parse(new TextDecoder().decode(frame)) as unknown;
    },
    encode(message) {
      return new TextEncoder().encode(JSON.stringify(message));
    },
  } satisfies WsCodec,
};
