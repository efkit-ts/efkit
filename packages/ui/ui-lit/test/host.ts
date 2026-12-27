import type { ElementLevel } from "@efkit/ui-platform-lit/controllers";
import type { Environment } from "@efkit/ui-platform-lit/environment";
import type { ReactiveController, ReactiveControllerHost } from "lit";

export class TestHost implements ReactiveControllerHost {
  readonly controllers = new Set<ReactiveController>();
  updates = 0;
  connected = false;
  __efkitLevel?: ElementLevel;

  addController(controller: ReactiveController): void {
    this.controllers.add(controller);
  }

  removeController(controller: ReactiveController): void {
    this.controllers.delete(controller);
  }

  requestUpdate(): void {
    this.updates += 1;
  }

  get updateComplete(): Promise<boolean> {
    return Promise.resolve(true);
  }

  connect(): void {
    this.connected = true;
    for (const controller of this.controllers) {
      controller.hostConnected?.();
    }
  }

  disconnect(): void {
    this.connected = false;
    for (const controller of this.controllers) {
      controller.hostDisconnected?.();
    }
  }

  update(): void {
    for (const controller of this.controllers) {
      controller.hostUpdate?.();
    }
  }

  static hostWith(environment: Environment): TestHost {
    const host = new TestHost();
    host.__efkitLevel = { environment, routerHost: undefined, server: false };
    return host;
  }

  static fakeEnvironment(resolve: (token: unknown) => unknown): Environment {
    return {
      resolve: resolve as Environment["resolve"],
      run: async (work, signal) => {
        const value = work();
        if (typeof value === "object" && value !== null && "~effect/Effect" in value) {
          const { Effect } = await import("effect");
          return (await Effect.runPromise(
            value as never,
            signal ? { signal } : undefined,
          )) as never;
        }
        return (await value) as never;
      },
    };
  }

  static settle(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 30));
  }
}
