import type { Environment } from "@efkit/ui-platform";
import type { Router } from "@efkit/ui-platform/router";
import type { Route } from "@efkit/ui-platform/router";
import type { Context } from "effect";
import type { EffectSlot, HookHost, RefSlot, StateSlot } from "../types/hooks.js";
import type { RouterHost } from "../types/router-host.js";
import { LitUiEnvironment } from "./lit-environment.js";

const elementHosts = new WeakMap<object, HookHost>();

function sameDeps(
  previous: readonly unknown[] | undefined,
  next: readonly unknown[] | undefined,
): boolean {
  if (previous === undefined || next === undefined) {
    return previous === next;
  }
  if (previous.length !== next.length) {
    return false;
  }
  for (let index = 0; index < previous.length; index += 1) {
    if (!Object.is(previous[index], next[index])) {
      return false;
    }
  }
  return true;
}

function createHost(key: string, schedule: () => void, server: boolean): HookHost {
  return {
    key,
    environment: undefined,
    routerHost: undefined,
    hooks: [],
    cursor: 0,
    pending: [],
    server,
    visited: false,
    schedule,
  };
}

function currentHost(): HookHost {
  const host = activeHost;
  if (!host) {
    throw new Error("Hooks can only be called while rendering a component through Efkit");
  }
  return host;
}

let activeHost: HookHost | undefined;

/**
 * The hook runtime shared by functional Lit components and LitElement subclasses: per-component
 * hook slots, effects committed after a render, and access to the current page environment.
 */
export const hookRuntime = {
  createHost,

  run<T>(host: HookHost, work: () => T): T {
    const previous = activeHost;
    activeHost = host;
    host.cursor = 0;
    try {
      return LitUiEnvironment.run(host.environment, work, host.routerHost);
    } finally {
      activeHost = previous;
    }
  },

  /** Commits effects recorded during the component's render, skipping server renders. */
  commit(host: HookHost): void {
    if (host.server) {
      host.pending.length = 0;
      return;
    }
    const pending = host.pending.splice(0);
    for (const slot of pending) {
      slot.cleanup?.();
      slot.cleanup = undefined;
      const cleanup = slot.pending?.();
      slot.pending = undefined;
      slot.cleanup = typeof cleanup === "function" ? cleanup : undefined;
    }
  },

  /** Runs every effect cleanup of a host and forgets its slots. */
  cleanup(host: HookHost): void {
    for (const slot of host.hooks) {
      if (slot?.kind === "effect") {
        slot.cleanup?.();
        slot.cleanup = undefined;
        slot.pending = undefined;
      }
    }
    host.pending.length = 0;
    host.hooks.length = 0;
  },

  useState<T>(initial: T | (() => T)): [T, (next: T | ((previous: T) => T)) => void] {
    const host = currentHost();
    const index = host.cursor++;
    let slot = host.hooks[index] as StateSlot | undefined;
    if (slot === undefined) {
      const value = typeof initial === "function" ? (initial as () => T)() : initial;
      const created: StateSlot = { kind: "state", value, setter: undefined };
      created.setter = (next: unknown) => {
        const value =
          typeof next === "function" ? (next as (previous: T) => T)(created.value as T) : next;
        if (!Object.is(value, created.value)) {
          created.value = value;
          host.schedule();
        }
      };
      slot = created;
      host.hooks[index] = slot;
    }
    return [slot.value as T, slot.setter as (next: T | ((previous: T) => T)) => void];
  },

  useRef<T>(initial: T): { current: T } {
    const host = currentHost();
    const index = host.cursor++;
    let slot = host.hooks[index] as RefSlot<T> | undefined;
    if (slot === undefined) {
      slot = { kind: "ref", current: initial };
      host.hooks[index] = slot;
    }
    return slot;
  },

  useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void {
    const host = currentHost();
    const index = host.cursor++;
    let slot = host.hooks[index] as EffectSlot | undefined;
    if (slot === undefined) {
      slot = {
        kind: "effect",
        deps: undefined,
        initialized: false,
        pending: undefined,
        cleanup: undefined,
      };
      host.hooks[index] = slot;
    }
    if (!slot.initialized || !sameDeps(slot.deps, deps)) {
      slot.initialized = true;
      slot.deps = deps;
      slot.pending = effect;
      if (!host.pending.includes(slot)) {
        host.pending.push(slot);
      }
    }
  },

  /** Resolves a service from the current component's environment. */
  service<I, S>(token: Context.Key<I, S>): S | undefined {
    return LitUiEnvironment.get()?.resolve(token);
  },

  /** The router of the page, subscribed so a route change renders the component again. */
  router(): Router<Route> {
    const host = currentHost();
    const routerHost = LitUiEnvironment.routerHost();
    if (!routerHost) {
      throw new Error("useRouter reads the router of its page: render the component through Efkit");
    }
    this.useEffect(() => routerHost.cells.subscribe(() => host.schedule()), [routerHost.cells]);
    return routerHost.router;
  },

  /** Runs a LitElement render with its element-owned hook state and environment. */
  runElement<T>(element: object, server: boolean, work: () => T): T {
    const level = (element as { __efkitLevel?: ElementLevel }).__efkitLevel;
    let host = elementHosts.get(element);
    if (!host) {
      host = createHost(
        "element",
        () => {
          const request = (element as { requestUpdate?: () => void }).requestUpdate;
          request?.call(element);
        },
        server,
      );
      elementHosts.set(element, host);
    }
    const client = LitUiEnvironment.client();
    host.environment = level?.environment ?? client?.environment;
    host.routerHost = level?.routerHost ?? client?.routerHost;
    host.server = server || level?.server === true;
    host.visited = true;
    return this.run(host, work);
  },

  commitElement(element: object): void {
    const host = elementHosts.get(element);
    if (host) {
      this.commit(host);
    }
  },

  disposeElement(element: object): void {
    const host = elementHosts.get(element);
    if (host) {
      this.cleanup(host);
      elementHosts.delete(element);
    }
  },
};

/** What a level binds to a custom element so its hooks can read the page environment. */
export interface ElementLevel {
  readonly environment: Environment | undefined;
  readonly routerHost: RouterHost | undefined;
  readonly server: boolean;
}
