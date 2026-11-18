import type { MessagingCodec } from "../types/messaging.js";

export const JsonMessageCodec: MessagingCodec = {
  encode(value) {
    const encoded = JSON.stringify(value);
    if (encoded === undefined) {
      throw new TypeError("Message is not JSON serializable");
    }
    return encoded;
  },
  decode(value) {
    if (value === null) {
      throw new TypeError("Cannot decode a null JSON message");
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(value));
  },
};
