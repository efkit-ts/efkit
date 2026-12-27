import type { ChannelTransport } from "./types.js";

/** A transport that keeps channel events in the current tab. */
export function localChannelTransport(): ChannelTransport {
  return {
    publish() {},
    subscribe() {
      return () => {};
    },
    dispose() {},
  };
}
