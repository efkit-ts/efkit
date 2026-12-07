import type { ApplicationContext, ApplicationHookContext, ModuleConfig } from "@efkit/core";
import type { ServiceClass } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/contracts";
import {
  createToken,
  DIContainer,
  invoke,
  Module,
  serviceKey,
  UseLayer,
  UseModule,
} from "@efkit/core";
import { methodDependency } from "@efkit/core/extension";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { createApplication } from "../src/index.js";
import { serviceFacts } from "./support/service-facts.js";

interface HandoffOptions {
  readonly classes: readonly ServiceClass[];
}

interface Probe {
  readonly copy?: boolean;
  readonly start?: (context: ApplicationContext) => unknown;
  readonly captured?: { lease?: ApplicationHookContext; config?: ModuleConfig<HandoffOptions> };
}

const Instances = createToken<readonly unknown[]>("handoff-instances");

function attempt(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
}

/** A capability that hands every class named in its registrations to one binding. */
function capability(probe: Probe = {}) {
  @Module()
  class Receiver {
    static configure(options: LazyOptions<HandoffOptions>) {
      return { module: Receiver, options };
    }
    onStartupInit(config: ModuleConfig<HandoffOptions>, context: ApplicationHookContext) {
      if (probe.captured) {
        probe.captured.lease = context;
        probe.captured.config = config;
      }
      const classes: ServiceClass[] = [];
      for (const registration of config.registrations) {
        for (const service of registration.options?.classes ?? []) {
          context.useLayer(service, probe.copy ? { ...registration } : registration);
          classes.push(service);
        }
      }
      context.useLayer({
        token: Instances,
        *use() {
          const instances: unknown[] = [];
          for (const service of classes) {
            instances.push(yield* serviceKey(service));
          }
          return instances;
        },
      });
    }
    onStartupStart(_config: unknown, context: ApplicationContext) {
      return probe.start?.(context);
    }
  }
  return Receiver;
}

describe("registration handoff", () => {
  it("builds a handed class with its owner's private service and gives the receiver nothing else", async () => {
    const Secret = createToken<string>("handoff-secret");
    class Handler {
      read() {
        return readSecret(this);
      }
    }
    const readSecret = methodDependency(
      Object.getOwnPropertyDescriptor(Handler.prototype, "read")!.value,
      Secret,
    );
    let secretError: unknown;
    let handed: unknown;
    const Receiver = capability({
      start: (context) => {
        handed = context.get(Handler);
        secretError = attempt(() => context.get(Secret));
      },
    });
    @Module()
    @UseLayer(Secret, "private")
    @UseModule(Receiver.configure({ classes: [Handler] }))
    class Orders {
      onApplicationExecute(_module: unknown, context: ApplicationContext) {
        expect(handed).toBeInstanceOf(Handler);
        expect((handed as Handler).read()).toBe("private");
        expect(context.get(Instances)).toEqual([handed]);
        expect(String(secretError)).toContain("Receiver cannot access provider");
      }
    }
    await Effect.runPromise(createApplication(Orders));
  });

  it("does not let another importer's handler use the first importer's private service", async () => {
    const Secret = createToken<string>("orders-secret");
    class OrderHandler {}
    class CustomerHandler {
      read() {}
    }
    methodDependency(
      Object.getOwnPropertyDescriptor(CustomerHandler.prototype, "read")!.value,
      Secret,
    );
    const Receiver = capability();
    @Module()
    @UseLayer(Secret, "private")
    @UseModule(Receiver.configure({ classes: [OrderHandler] }))
    class Orders {}
    @Module()
    @UseModule(Receiver.configure({ classes: [CustomerHandler] }))
    class Customers {}
    @Module()
    @UseModule(Orders)
    @UseModule(Customers)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Customers cannot access provider",
    );
  });

  it("rejects a copied registration and a call after the init lease is released", async () => {
    class Handler {}
    const copied = capability({ copy: true });
    @Module()
    @UseModule(copied.configure({ classes: [Handler] }))
    class Copied {}
    await expect(Effect.runPromise(createApplication(Copied))).rejects.toThrow(
      "cannot use another module's registration",
    );

    const captured: NonNullable<Probe["captured"]> = {};
    const Receiver = capability({ captured });
    @Module()
    @UseModule(Receiver.configure({ classes: [Handler] }))
    class Released {
      onApplicationExecute() {
        const registration = captured.config!.registrations[0]!;
        expect(() => captured.lease!.useLayer(Handler, registration)).toThrow(/active init hook/);
      }
    }
    await Effect.runPromise(createApplication(Released));
    const registration = captured.config!.registrations[0]!;
    expect(() => captured.lease!.useLayer(Handler, registration)).toThrow(/active init hook/);
  });

  it("shares one instance between owners and requires its dependencies to be visible to each", async () => {
    const Common = createToken<string>("handoff-common");
    const Private = createToken<string>("handoff-private");
    class Shared {
      read() {
        return readCommon(this);
      }
    }
    const readCommon = methodDependency(
      Object.getOwnPropertyDescriptor(Shared.prototype, "read")!.value,
      Common,
    );
    class OnlyOrders {
      read() {}
    }
    methodDependency(Object.getOwnPropertyDescriptor(OnlyOrders.prototype, "read")!.value, Private);
    let instances: readonly unknown[] = [];
    const Receiver = capability({
      start: (context) => {
        instances = context.get(Instances);
      },
    });
    @Module({ visibility: "global" })
    @UseLayer(Common, "common")
    class Database {}
    @Module()
    @UseLayer(Private, "orders")
    @UseModule(Receiver.configure({ classes: [Shared] }))
    class Orders {}
    @Module()
    @UseModule(Receiver.configure({ classes: [Shared] }))
    class Customers {}
    @Module()
    @UseModule(Database)
    @UseModule(Orders)
    @UseModule(Customers)
    class Root {}
    await Effect.runPromise(createApplication(Root));
    const [first, second] = instances;
    expect(first).toBe(second);
    expect((first as Shared).read()).toBe("common");

    const Strict = capability();
    @Module()
    @UseLayer(Private, "orders")
    @UseModule(Strict.configure({ classes: [OnlyOrders] }))
    class StrictOrders {}
    @Module()
    @UseModule(Strict.configure({ classes: [OnlyOrders] }))
    class StrictCustomers {}
    @Module()
    @UseModule(StrictOrders)
    @UseModule(StrictCustomers)
    class StrictRoot {}
    await expect(Effect.runPromise(createApplication(StrictRoot))).rejects.toThrow(
      "StrictCustomers cannot access provider",
    );
  });

  it("reuses an owner's explicit binding and keeps the receiver's access after a dynamic registration", async () => {
    const Dynamic = createToken<string>("handoff-dynamic");
    class Handler {}
    let afterRegistration: unknown;
    const Receiver = capability({
      start: (context) =>
        Effect.gen(function* () {
          yield* context.get(DIContainer).register({ token: Dynamic, use: "later" });
          afterRegistration = context.get(Handler);
        }),
    });
    @Module()
    @UseLayer(Handler)
    @UseModule(Receiver.configure({ classes: [Handler] }))
    class Orders {
      onApplicationExecute(_module: unknown, context: ApplicationContext) {
        expect(context.get(Handler)).toBe(afterRegistration);
        expect(context.get(Instances)).toEqual([context.get(Handler)]);
      }
    }
    await Effect.runPromise(createApplication(Orders));
  });

  it("grants a handed class its owner's private class service through serviceKey", async () => {
    class Secret {
      readonly value = "private";
    }
    class Handler {
      *read() {
        const secret = yield* serviceKey(Secret, this);
        return secret.value;
      }
    }
    serviceFacts(Handler, Secret);
    class OtherHandler {
      *read() {
        const secret = yield* serviceKey(Secret, this);
        return secret.value;
      }
    }
    serviceFacts(OtherHandler, Secret);
    let handed: unknown;
    const Receiver = capability({
      start: (context) =>
        Effect.map(
          invoke(() => context.get(Handler).read()),
          (value: unknown) => {
            handed = value;
          },
        ),
    });
    @Module()
    @UseLayer(Secret)
    @UseModule(Receiver.configure({ classes: [Handler] }))
    class Orders {}
    await Effect.runPromise(createApplication(Orders));
    expect(handed).toBe("private");

    const Strict = capability();
    @Module()
    @UseLayer(Secret)
    @UseModule(Strict.configure({ classes: [OtherHandler] }))
    class StrictOrders {}
    @Module()
    @UseModule(Strict.configure({ classes: [OtherHandler] }))
    class Customers {}
    @Module()
    @UseModule(StrictOrders)
    @UseModule(Customers)
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Customers cannot access provider: Secret",
    );
  });

  it("does not extend the handed binding to modules the receiver imports", async () => {
    class Handler {}
    let error: unknown;
    @Module()
    class Sub {
      onStartupStart(_config: unknown, context: ApplicationContext) {
        error = attempt(() => context.get(Handler));
      }
    }
    const Receiver = capability();
    UseModule(Sub)(Receiver);
    @Module()
    @UseModule(Receiver.configure({ classes: [Handler] }))
    class Orders {}
    await Effect.runPromise(createApplication(Orders));
    expect(String(error)).toContain("Sub cannot access provider");
  });
});
