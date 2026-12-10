import type { MessagingCodec } from "../types/messaging.js";

const decoder = new TextDecoder("utf-8", { fatal: true });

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
    return JSON.parse(decoder.decode(value));
  },
};
