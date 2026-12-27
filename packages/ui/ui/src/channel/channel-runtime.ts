import type { ChannelClient, ChannelEvent, ChannelOptions, ChannelTransport } from "./types.js";
import { ALL_EVENTS } from "./all-events.js";
import { createChannelTransport } from "./channel-transport.js";

type UnknownListener = (payload: unknown) => void;
type UnknownAllListener = (event: ChannelEvent<Record<string, unknown>>) => void;

export interface ChannelRuntime<Events> {
  readonly client: ChannelClient<Events>;
  readonly dispose: () => void;
  readonly onSubscribe: (listener: (type: string) => void) => () => void;
  readonly onUnsubscribe: (listener: (type: string) => void) => () => void;
}

function notify(listeners: ReadonlySet<(type: string) => void>, type: string): void {
  for (const listener of listeners) {
    try {
      listener(type);
    } catch {
      // One observer must not stop the others.
    }
  }
}

function deliver(
  specific: Map<string, Set<UnknownListener>>,
  all: Set<UnknownAllListener>,
  type: string,
  payload: unknown,
): void {
  const listeners = specific.get(type);
  if (listeners !== undefined) {
    for (const listener of listeners) {
      try {
        listener(payload);
      } catch {
        // One listener must not stop the others.
      }
    }
  }
  if (all.size > 0) {
    const event = { type, payload };
    for (const listener of all) {
      try {
        listener(event);
      } catch {
        // One listener must not stop the others.
      }
    }
  }
}

/** Creates the client runtime of one channel; its layer finalizer calls `dispose`. */
export function createChannelRuntime<Events>(
  name: string,
  options: ChannelOptions = {},
): ChannelRuntime<Events> {
  const specific = new Map<string, Set<UnknownListener>>();
  const all = new Set<UnknownAllListener>();
  const subscribeListeners = new Set<(type: string) => void>();
  const unsubscribeListeners = new Set<(type: string) => void>();
  const factory = options.transport ?? createChannelTransport;
  let transport: ChannelTransport | undefined;
  let unsubscribe: (() => void) | undefined;
  let disposed = false;

  const ensureTransport = (): ChannelTransport | undefined => {
    if (disposed) {
      return undefined;
    }
    if (transport === undefined) {
      transport = factory(name);
      unsubscribe = transport.subscribe((type, payload) => {
        if (!disposed) {
          deliver(specific, all, type, payload);
        }
      });
    }
    return transport;
  };

  const emit = (type: string, payload: unknown): void => {
    if (disposed) {
      return;
    }
    const wire = ensureTransport();
    if (wire !== undefined) {
      try {
        wire.publish(type, payload);
      } catch (error) {
        console.error("UI channel failed to publish", error);
      }
    }
    deliver(specific, all, type, payload);
  };

  const on = (type: string, listener: UnknownListener): (() => void) => {
    if (disposed) {
      return () => {};
    }
    ensureTransport();
    if (type === ALL_EVENTS) {
      const wildcard = listener as UnknownAllListener;
      const entry: UnknownAllListener = (event) => wildcard(event);
      const wasEmpty = all.size === 0;
      all.add(entry);
      if (wasEmpty) {
        notify(subscribeListeners, ALL_EVENTS);
      }
      return () => {
        if (!all.delete(entry)) {
          return;
        }
        if (all.size === 0) {
          notify(unsubscribeListeners, ALL_EVENTS);
        }
      };
    }
    let listeners = specific.get(type);
    if (listeners === undefined) {
      listeners = new Set();
      specific.set(type, listeners);
    }
    const entry: UnknownListener = (payload) => listener(payload);
    const wasEmpty = listeners.size === 0;
    listeners.add(entry);
    if (wasEmpty) {
      notify(subscribeListeners, type);
    }
    return () => {
      const current = specific.get(type);
      if (current === undefined || !current.delete(entry)) {
        return;
      }
      if (current.size === 0) {
        specific.delete(type);
        notify(unsubscribeListeners, type);
      }
    };
  };

  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    specific.clear();
    all.clear();
    unsubscribe?.();
    unsubscribe = undefined;
    transport?.dispose();
    transport = undefined;
  };

  const client: ChannelClient<Events> = {
    name,
    emit: emit as ChannelClient<Events>["emit"],
    on: on as ChannelClient<Events>["on"],
  };

  const onSubscribe = (listener: (type: string) => void): (() => void) => {
    subscribeListeners.add(listener);
    return () => {
      subscribeListeners.delete(listener);
    };
  };

  const onUnsubscribe = (listener: (type: string) => void): (() => void) => {
    unsubscribeListeners.add(listener);
    return () => {
      unsubscribeListeners.delete(listener);
    };
  };

  return { client, dispose, onSubscribe, onUnsubscribe };
}
