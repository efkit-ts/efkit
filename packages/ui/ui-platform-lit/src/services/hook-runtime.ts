import type { Environment } from "@efkit/ui-platform";
import type { Route, Router } from "@efkit/ui-platform/router";
import type { Context } from "effect";
import type { ReactiveController } from "lit";
import type { LitElement } from "lit";
import { ContextConsumer } from "@lit/context";
import type { ElementLevel, HookContext, HookHost, TemplateHost } from "../types/hooks.js";
import type { RouterHost } from "../types/router-host.js";
import { levelContext } from "./level-context.js";
import { LitUiEnvironment } from "./lit-environment.js";
import { RouterController } from "./router-controller.js";

let activeContext: HookContext | undefined;

LitUiEnvironment.setCurrent({
  environment: () => activeContext?.getLevel().environment,
  routerHost: () => activeContext?.getLevel().routerHost,
});

function currentContext(): HookContext {
  if (!activeContext) {
    throw new Error("Hooks can only be called while rendering a component through Efkit");
  }
  return activeContext;
}

function runContext<T>(context: HookContext, work: () => T): T {
  const previous = activeContext;
  activeContext = context;
  context.cursor = 0;
  try {
    return work();
  } finally {
    activeContext = previous;
  }
}

/** The host object of a functional Lit template component. */
class FunctionalHost implements TemplateHost, HookContext {
  readonly host: HookHost = this;
  readonly slots: unknown[] = [];
  cursor = 0;
  component?: unknown;
  environment: Environment | undefined;
  routerHost: RouterHost | undefined;
  server: boolean;
  visited = false;
  #controllers = new Set<ReactiveController>();
  #connected = false;
  #schedule: () => void;

  constructor(
    readonly key: string,
    schedule: () => void,
    server: boolean,
  ) {
    this.#schedule = schedule;
    this.server = server;
  }

  get isConnected(): boolean {
    return this.#connected;
  }

  get updateComplete(): Promise<boolean> {
    return Promise.resolve(true);
  }

  addController(controller: ReactiveController): void {
    this.#controllers.add(controller);
    if (this.#connected) {
      controller.hostConnected?.();
    }
  }

  removeController(controller: ReactiveController): void {
    this.#controllers.delete(controller);
  }

  requestUpdate(): void {
    if (this.#connected) {
      this.#schedule();
    }
  }

  getLevel(): ElementLevel {
    return {
      environment: this.environment,
      routerHost: this.routerHost,
      server: this.server,
    };
  }

  connect(): void {
    if (this.#connected || this.server) {
      return;
    }
    this.#connected = true;
    for (const controller of this.#controllers) {
      controller.hostConnected?.();
    }
  }

  disconnect(): void {
    if (!this.#connected) {
      return;
    }
    this.#connected = false;
    for (const controller of this.#controllers) {
      controller.hostDisconnected?.();
    }
  }
}

/** The hook context of a LitElement host, created when its update runs. */
class ElementHookContext implements HookContext {
  readonly host: HookHost;
  readonly slots: unknown[] = [];
  cursor = 0;
  #consumer: ContextConsumer<typeof levelContext, LitElement & HTMLElement> | undefined;
  #server = false;

  constructor(private readonly element: LitElement & { __efkitLevel?: ElementLevel }) {
    this.host = element as unknown as HookHost;
  }

  setServer(server: boolean): void {
    this.#server = server;
  }

  getLevel(): ElementLevel {
    const own = this.element.__efkitLevel;
    if (own !== undefined) {
      return own;
    }
    if (!this.#consumer && this.element.isConnected) {
      this.#consumer = new ContextConsumer(this.element as LitElement & HTMLElement, {
        context: levelContext,
        subscribe: true,
      });
    }
    const provided = this.#consumer?.value;
    if (provided !== undefined) {
      return provided;
    }
    const client = LitUiEnvironment.client();
    return {
      environment: client?.environment,
      routerHost: client?.routerHost,
      server: this.#server,
    };
  }
}

const elementContexts = new WeakMap<object, ElementHookContext>();

/**
 * The Lit-native hook bridge. Hook calls are thin facades over Lit reactive controllers attached to
 * the host element or functional component; the runtime only maps call sites to controller slots
 * and runs them with the level context current during render.
 */
export const hookRuntime = {
  createHost(key: string, schedule: () => void, server: boolean): TemplateHost {
    return new FunctionalHost(key, schedule, server);
  },

  run<T>(host: TemplateHost, work: () => T): T {
    const functional = host as FunctionalHost;
    return LitUiEnvironment.run(
      functional.environment,
      () => runContext(functional, work),
      functional.routerHost,
    );
  },

  /** Connects a functional component host after its template renders. */
  commit(host: TemplateHost): void {
    (host as FunctionalHost).connect();
  },

  /** Disconnects a functional component host and forgets its controllers. */
  cleanup(host: TemplateHost): void {
    const functional = host as FunctionalHost;
    functional.disconnect();
    functional.slots.length = 0;
  },

  /** Runs a LitElement update with its element-owned controller slots and level context. */
  runElement<T>(element: object, server: boolean, work: () => T): T {
    let context = elementContexts.get(element);
    if (!context) {
      context = new ElementHookContext(element as LitElement & { __efkitLevel?: ElementLevel });
      elementContexts.set(element, context);
    }
    context.setServer(server);
    const level = (element as { __efkitLevel?: ElementLevel }).__efkitLevel;
    const run = () => runContext(context, work);
    return level ? LitUiEnvironment.run(level.environment, run, level.routerHost) : run();
  },

  /** Returns the controller at the current hook call site, creating and attaching it once. */
  controller<T extends ReactiveController>(create: (host: HookHost, context: HookContext) => T): T {
    const context = currentContext();
    const index = context.cursor++;
    let controller = context.slots[index] as T | undefined;
    if (controller === undefined) {
      controller = create(context.host, context);
      context.slots[index] = controller;
      context.host.addController(controller);
    }
    return controller;
  },

  /** The environment of the component being rendered, from the nearest Lit context or level. */
  environment(): Environment | undefined {
    if (activeContext) {
      return activeContext.getLevel().environment;
    }
    return LitUiEnvironment.get();
  },

  /** Resolves a service from the current component's environment. */
  service<I, S>(token: Context.Key<I, S>): S | undefined {
    if (activeContext) {
      return activeContext.getLevel().environment?.resolve(token);
    }
    return LitUiEnvironment.get()?.resolve(token);
  },

  /** The router of the page, subscribed through a reactive controller. */
  router(): Router<Route> {
    return this.controller((host, context) => new RouterController(host, context)).configure();
  },
};
