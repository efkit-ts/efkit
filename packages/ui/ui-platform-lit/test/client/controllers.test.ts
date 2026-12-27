import type { Environment } from "@efkit/ui-platform";
import { createClientEnvironment } from "@efkit/ui-platform/hydration";
import { Context, Layer } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import type { ElementLevel } from "../../src/types/level.js";
import { ServerActionsController } from "../../src/client/server-actions-controller.js";
import { useEffectCallback } from "../../src/client/use-effect-callback.js";
import { useServerAction } from "../../src/client/use-server-action.js";
import { useStream } from "../../src/client/use-stream.js";
import { EfkitController } from "../../src/controllers.js";
import { createCells } from "../../src/services/cells.js";
import { LitUiEnvironment } from "../../src/services/lit-environment.js";
import { RouterController } from "../../src/services/router-controller.js";

class Label extends Context.Service<Label, string>()("test/lit-controller/Label") {}

class TestHost {
  readonly controllers = new Set<{
    hostConnected?(): void;
    hostDisconnected?(): void;
    hostUpdate?(): void;
  }>();
  updates = 0;
  __efkitLevel?: ElementLevel;

  addController(controller: {
    hostConnected?(): void;
    hostDisconnected?(): void;
    hostUpdate?(): void;
  }): void {
    this.controllers.add(controller);
  }

  removeController(controller: unknown): void {
    this.controllers.delete(controller as never);
  }

  requestUpdate(): void {
    this.updates += 1;
  }

  get updateComplete(): Promise<boolean> {
    return Promise.resolve(true);
  }

  connect(): void {
    for (const controller of this.controllers) {
      controller.hostConnected?.();
    }
  }

  disconnect(): void {
    for (const controller of this.controllers) {
      controller.hostDisconnected?.();
    }
  }

  update(): void {
    for (const controller of this.controllers) {
      controller.hostUpdate?.();
    }
  }
}

class LabelController extends EfkitController {
  get label(): string | undefined {
    return this.resolve(Label);
  }
}

function fakeEnvironment(resolve: (token: unknown) => unknown): Environment {
  return {
    resolve: resolve as Environment["resolve"],
    run: async (work) => work() as never,
  };
}

afterEach(() => {
  LitUiEnvironment.setClient(undefined);
});

async function until<T>(read: () => T | undefined): Promise<T> {
  const deadline = Date.now() + 2000;
  for (;;) {
    const value = read();
    if (value !== undefined) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error("The controller did not reach the expected state in time");
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("Lit Effect environment controllers", () => {
  it("resolves services from the browser client environment", () => {
    const environment = fakeEnvironment((token) => (token === Label ? "client" : undefined));
    LitUiEnvironment.setClient({ environment, routerHost: undefined as never });
    const host = new TestHost();
    const controller = new LabelController(host as never);
    expect(controller.label).toBe("client");
  });

  it("falls back to the level bound to a server-rendered element", () => {
    const environment = fakeEnvironment((token) => (token === Label ? "server" : undefined));
    const host = new TestHost();
    host.__efkitLevel = { environment, routerHost: undefined, server: true };
    const controller = new LabelController(host as never);
    expect(controller.label).toBe("server");
  });

  it("subscribes a router controller to cells while connected and unsubscribes on disconnect", () => {
    const cells = createCells();
    const router = { name: "router" };
    const environment = fakeEnvironment(() => undefined);
    LitUiEnvironment.setClient({
      environment,
      routerHost: { router: router as never, cells },
    });
    const host = new TestHost();
    const controller = new RouterController(host as never);
    expect(controller.router).toBe(router);
    host.connect();
    const cell = cells.cell(0);
    cell.value = 1;
    expect(host.updates).toBe(1);
    host.disconnect();
    cell.value = 2;
    expect(host.updates).toBe(1);
  });

  it("runs server action callbacks in the resolved environment", async () => {
    const environment = fakeEnvironment(() => undefined);
    LitUiEnvironment.setClient({ environment, routerHost: undefined as never });
    const host = new TestHost();
    const actions = new ServerActionsController(host as never);
    const run = actions.effectCallback((value: number) => value + 1);
    expect(await run(41)).toBe(42);
  });

  it("follows a stream while connected, restarts on dependency changes, and stops on disconnect", async () => {
    const host = new TestHost();
    let dependency = 0;
    let closes = 0;
    const runs: number[] = [];
    const state = useStream(
      host as never,
      (signal) => ({
        async *[Symbol.asyncIterator]() {
          runs.push(dependency);
          try {
            yield dependency;
            await new Promise<void>((resolve) => {
              signal.addEventListener("abort", () => resolve(), { once: true });
            });
          } finally {
            closes += 1;
          }
        },
      }),
      { initial: () => dependency, deps: () => [dependency] },
    );

    expect(state.value).toBe(0);
    host.connect();
    await until(() => (runs.length === 1 ? runs.length : undefined));
    dependency = 1;
    host.update();
    await until(() => (runs.length === 2 ? runs.length : undefined));
    expect(state.value).toBe(1);
    host.disconnect();
    await until(() => (closes === 2 ? closes : undefined));
    expect(closes).toBe(2);
  });

  it("exposes source failures", async () => {
    const host = new TestHost();
    const state = useStream(
      host as never,
      async () => {
        throw new Error("stream failed");
      },
      { initial: () => "pending" },
    );
    host.connect();
    await until(() => (state.error instanceof Error ? state.error : undefined));
    expect(state.error).toEqual(new Error("stream failed"));
    host.disconnect();
  });

  it("closes a stream that resolves after its host disconnects", async () => {
    const host = new TestHost();
    let resolve: (iterable: AsyncIterable<number>) => void = () => {
      throw new Error("The stream source was not started");
    };
    let closed = false;
    useStream(
      host as never,
      () =>
        new Promise<AsyncIterable<number>>((complete) => {
          resolve = complete;
        }),
      { initial: () => 0 },
    );
    host.connect();
    host.disconnect();
    resolve({
      [Symbol.asyncIterator]: () => ({
        next: async () => ({ done: false, value: 1 }),
        return: async () => {
          closed = true;
          return { done: true, value: undefined };
        },
      }),
    });
    await until(() => (closed ? closed : undefined));
    expect(closed).toBe(true);
  });

  it("resolves the environment lazily when a wrapped server action is called", async () => {
    const environment = await createClientEnvironment(Layer.succeed(Label, "client"));
    try {
      const host = new TestHost();
      const run = useServerAction(host as never, function* (value: number) {
        const label = yield* Label;
        return `${label}:${value}`;
      });
      LitUiEnvironment.setClient({ environment, routerHost: undefined as never });
      expect(await run(1)).toBe("client:1");
    } finally {
      await environment.dispose();
    }
  });

  it("wraps effect callbacks for a host and for a controller", async () => {
    const environment = fakeEnvironment(() => undefined);
    LitUiEnvironment.setClient({ environment, routerHost: undefined as never });
    const host = new TestHost();
    const fromHost = useEffectCallback(host as never, (value: number) => value * 2);
    const controller = new LabelController(host as never);
    const fromController = useEffectCallback(controller, (value: number) => value * 3);
    expect(await fromHost(2)).toBe(4);
    expect(await fromController(2)).toBe(6);
  });

  it("reports a missing environment when a wrapped callable is called", () => {
    const host = new TestHost();
    const run = useServerAction(host as never, (value: number) => value + 1);
    expect(() => run(1)).toThrow("read the environment of their page's module");
  });

  it("reports a missing environment through controller resolution", () => {
    const host = new TestHost();
    const controller = new LabelController(host as never);
    expect(controller.label).toBeUndefined();
  });
});
