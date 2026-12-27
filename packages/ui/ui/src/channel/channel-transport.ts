import type { ChannelTransport } from "./types.js";

const CHANNEL_PREFIX = "efkit:ui:channel:";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function isWireMessage(
  value: unknown,
): value is { readonly type: string; readonly payload: unknown } {
  return isRecord(value) && typeof value.type === "string" && "payload" in value;
}

function localTransport(): ChannelTransport {
  return {
    publish() {},
    subscribe() {
      return () => {};
    },
    dispose() {},
  };
}

function createBroadcastTransport(name: string): ChannelTransport | undefined {
  if (typeof globalThis.BroadcastChannel !== "function") {
    return undefined;
  }
  let channel: BroadcastChannel;
  try {
    channel = new BroadcastChannel(`${CHANNEL_PREFIX}${name}`);
  } catch {
    return undefined;
  }
  let listener: ((type: string, payload: unknown) => void) | undefined;
  let disposed = false;
  channel.onmessage = (event: MessageEvent) => {
    if (disposed || !isWireMessage(event.data)) {
      return;
    }
    listener?.(event.data.type, event.data.payload);
  };
  return {
    publish(type, payload) {
      if (!disposed) {
        channel.postMessage({ type, payload });
      }
    },
    subscribe(next) {
      listener = next;
      return () => {
        if (listener === next) {
          listener = undefined;
        }
      };
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      listener = undefined;
      channel.onmessage = null;
      channel.close();
    },
  };
}

/** Creates the default cross-tab transport: BroadcastChannel when available, otherwise local-only. */
export function createChannelTransport(name: string): ChannelTransport {
  return createBroadcastTransport(name) ?? localTransport();
}
