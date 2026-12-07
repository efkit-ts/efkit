import type { ApplicationContext, ApplicationHookContext } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/contracts";
import {
  createModuleRuntime,
  createToken,
  DIContainer,
  invoke,
  Module,
  ModuleInfo,
  serviceKey,
  SettingsService,
  UseLayer,
  UseModule,
} from "@efkit/core";
import { metadata, methodDependency } from "@efkit/core/extension";
import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import { createApplication } from "../src/index.js";
import { serviceFacts } from "./support/service-facts.js";

class GatewayService {
  send(id: string): string {
    return `sent ${id}`;
  }
}

class PaymentService {
  *charge(id: string) {
    const gateway = yield* serviceKey(GatewayService, this);
    return gateway.send(id);
  }
  *gateway() {
    return yield* serviceKey(GatewayService, this);
  }
}
serviceFacts(PaymentService, GatewayService);

class OrderService {
  *payment() {
    return yield* serviceKey(PaymentService, this);
  }
  *place(id: string) {
    const payment = yield* serviceKey(PaymentService, this);
    return yield* payment.charge(id);
  }
}
serviceFacts(OrderService, PaymentService);

class Leaf {
  *gateway() {
    return yield* serviceKey(GatewayService, this);
  }
}
serviceFacts(Leaf, GatewayService);

class BasePayment {
  *charge(id: string) {
    const gateway = yield* serviceKey(GatewayService, this);
    return gateway.send(id);
  }
}
serviceFacts(BasePayment, GatewayService);

class ExtendedPayment extends BasePayment {
  *twice(id: string) {
    return `${yield* this.charge(id)}+${yield* this.charge(id)}`;
  }
}
serviceFacts(ExtendedPayment, GatewayService);

abstract class AbstractPayment {
  abstract charge(id: string): Generator<never, string, any>;
}

class SqlPayment extends AbstractPayment {
  *charge(id: string) {
    const gateway = yield* serviceKey(GatewayService, this);
    return gateway.send(id);
  }
}
serviceFacts(SqlPayment, GatewayService);

class Checkout {
  *pay(id: string) {
    const payment = yield* serviceKey(AbstractPayment, this);
    return yield* payment.charge(id);
  }
}
serviceFacts(Checkout, AbstractPayment);

class ViewReader {
  *view() {
    const settings = yield* serviceKey(SettingsService, this);
    const info = yield* serviceKey(ModuleInfo, this);
    return { config: settings.getModuleConfig(), module: info.module };
  }
}
serviceFacts(ViewReader, SettingsService, ModuleInfo);

class SecretService {
  readonly value = "secret";
}

class Locked {
  *read() {
    const secret = yield* serviceKey(SecretService, this);
    return secret.value;
  }
}
serviceFacts(Locked, SecretService);

let sequence = 1;

class Sequenced {
  readonly id = sequence++;
}

class Identified {
  *read() {
    const sequenced = yield* serviceKey(Sequenced, this);
    return sequenced.id;
  }
}
serviceFacts(Identified, Sequenced);

class Left {
  *read() {
    yield* serviceKey(Right, this);
    return "left";
  }
}

class Right {
  *read() {
    yield* serviceKey(Left, this);
    return "right";
  }
}
serviceFacts(Left, Right);
serviceFacts(Right, Left);

const MethodDependency = createToken<string>("mixed-method");

class FactDependency {
  constructor(readonly label: string) {}
}

function tag() {
  return <This extends object>(
    method: (this: This) => string,
    _context: ClassMethodDecoratorContext<This, (this: This) => string>,
  ) => {
    function wrapped(this: This): string {
      return `${resolve(this)}:${method.call(this)}`;
    }
    const resolve = methodDependency(wrapped, MethodDependency);
    return wrapped;
  };
}

class Mixed {
  @tag()
  label(): string {
    return "mixed";
  }

  methodFact() {
    return readFact(this);
  }

  *fact() {
    return yield* serviceKey(FactDependency, this);
  }
}
const readFact = methodDependency(
  Object.getOwnPropertyDescriptor(Mixed.prototype, "methodFact")!.value,
  FactDependency,
);
serviceFacts(Mixed, FactDependency);

function run<T>(thunk: () => Generator<never, T, never>): Promise<T> {
  return Effect.runPromise(invoke(thunk));
}

/** A module whose hooks record their stage and read `GatewayService` through the instance. */
function recording(calls: string[]) {
  class Recording {
    *send(stage: string) {
      const gateway = yield* serviceKey(GatewayService, this);
      return gateway.send(stage);
    }
    *onStartupInit() {
      calls.push(yield* this.send("init"));
    }
    *onStartupStart() {
      calls.push(yield* this.send("start"));
    }
    *onStartupReady() {
      calls.push(yield* this.send("ready"));
    }
    *onApplicationExecute() {
      calls.push(yield* this.send("execute"));
    }
  }
  serviceFacts(Recording, GatewayService);
  return Recording;
}

function counting(hooks: string[]) {
  class Counting {
    onStartupStart() {
      hooks.push("start");
    }
    onStartupReady() {
      hooks.push("ready");
    }
    onApplicationExecute() {
      hooks.push("execute");
    }
  }
  return Counting;
}

describe("class services", () => {
  it("binds each dependency once, to the instance a hook reads, at three levels", async () => {
    let gateway: GatewayService;
    @Module()
    @UseLayer(GatewayService)
    class GatewayModule {
      onApplicationExecute(_module: unknown, app: ApplicationContext) {
        gateway = app.get(GatewayService);
      }
    }
    @Module()
    @UseModule(GatewayModule)
    @UseLayer(PaymentService)
    class PaymentModule {}
    @Module()
    @UseModule(PaymentModule)
    @UseLayer(OrderService)
    class OrderModule {
      async onApplicationExecute(_module: unknown, app: ApplicationContext) {
        const order = app.get(OrderService);
        const payment = app.get(PaymentService);
        expect(await run(() => order.payment())).toBe(payment);
        expect(await run(() => payment.gateway())).toBe(gateway);
        expect(await run(() => order.place("42"))).toBe("sent 42");
      }
    }
    await Effect.runPromise(createApplication(OrderModule));
  });

  it("rejects a missing dependency before any start, ready or execute hook runs", async () => {
    const hooks: string[] = [];
    @Module()
    @UseLayer(PaymentService)
    class Root extends counting(hooks) {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Missing provider: GatewayService",
    );
    expect(hooks).toEqual([]);
  });

  it("rejects a dependency that is private to a sibling module before any hook runs", async () => {
    const hooks: string[] = [];
    @Module()
    @UseLayer(GatewayService)
    class GatewayModule {}
    @Module()
    @UseLayer(PaymentService)
    class PaymentModule {}
    @Module()
    @UseModule(GatewayModule)
    @UseModule(PaymentModule)
    class Root extends counting(hooks) {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "PaymentModule cannot access provider: GatewayService",
    );
    expect(hooks).toEqual([]);
  });

  it("reaches an imported module's providers, never back to the importer or through a grandchild", async () => {
    @Module()
    @UseLayer(GatewayService)
    class GatewayModule {}
    @Module()
    @UseLayer(Leaf)
    class LeafModule {}
    @Module()
    @UseModule(LeafModule)
    @UseLayer(GatewayService)
    class Parent {}
    await expect(Effect.runPromise(createApplication(Parent))).rejects.toThrow(
      "LeafModule cannot access provider: GatewayService",
    );
    @Module()
    @UseModule(GatewayModule)
    class MiddleModule {}
    @Module()
    @UseModule(MiddleModule)
    @UseLayer(Leaf)
    class Grandparent {}
    await expect(Effect.runPromise(createApplication(Grandparent))).rejects.toThrow(
      "Grandparent cannot access provider: GatewayService",
    );
    @Module()
    @UseModule(MiddleModule)
    @UseModule(GatewayModule)
    @UseLayer(Leaf)
    class Direct {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(yield* invoke(() => context.get(Leaf).gateway())).toBe(context.get(GatewayService));
      }
    }
    await Effect.runPromise(createApplication(Direct));
  });

  it("follows the shared and global import rules of constructor injection", async () => {
    @Module()
    @UseLayer(GatewayService)
    class GatewayModule {}
    @Module()
    @UseLayer(Leaf)
    class LeafModule {}
    @Module()
    @UseModule(GatewayModule)
    @UseModule(LeafModule)
    class Unshared {}
    await expect(Effect.runPromise(createApplication(Unshared))).rejects.toThrow(
      "LeafModule cannot access provider: GatewayService",
    );
    @Module()
    @UseModule(GatewayModule, { shared: true })
    @UseModule(LeafModule)
    class Shared {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(yield* invoke(() => context.get(Leaf).gateway())).toBe(context.get(GatewayService));
      }
    }
    await Effect.runPromise(createApplication(Shared));
    @Module({ visibility: "global" })
    @UseLayer(GatewayService)
    class GlobalGateway {}
    @Module()
    @UseLayer(Leaf)
    class GlobalLeaf {}
    @Module()
    @UseModule(GlobalGateway)
    @UseModule(GlobalLeaf)
    class GlobalRoot {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(yield* invoke(() => context.get(Leaf).gateway())).toBe(context.get(GatewayService));
      }
    }
    await Effect.runPromise(createApplication(GlobalRoot));
  });

  it("binds inherited facts for a subclass and reads a class implementation's facts", async () => {
    @Module()
    @UseLayer(GatewayService)
    @UseLayer(ExtendedPayment)
    @UseLayer({ token: AbstractPayment, use: SqlPayment })
    @UseLayer(Checkout)
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(yield* invoke(() => context.get(ExtendedPayment).twice("1"))).toBe("sent 1+sent 1");
        const payment = context.get(AbstractPayment);
        expect(payment).toBeInstanceOf(SqlPayment);
        expect(yield* invoke(() => payment.charge("2"))).toBe("sent 2");
        expect(yield* invoke(() => context.get(Checkout).pay("3"))).toBe("sent 3");
      }
    }
    const definition = createModuleRuntime().composer.compose(Root, metadata.snapshot());
    const plan = definition.providers.find(({ provider }) => provider.token === ExtendedPayment);
    expect(plan?.dependencies).toEqual([GatewayService]);
    await Effect.runPromise(createApplication(Root));
  });

  it("leaves a factory-produced instance unbound, so its calls read the Effect context", async () => {
    @Module()
    @UseLayer({
      token: PaymentService,
      *use() {
        return new PaymentService();
      },
    })
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        const payment = context.get(PaymentService);
        const charge = () => invoke(() => payment.charge("1"));
        const failure = yield* Effect.exit(charge());
        expect(Exit.isFailure(failure)).toBe(true);
        expect(String(failure)).toContain("Service not found");
        const provide = Effect.provideService(serviceKey(GatewayService), new GatewayService());
        expect(yield* charge().pipe(provide)).toBe("sent 1");
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("resolves built-ins to the owning module's view", async () => {
    interface Options {
      readonly name: string;
    }
    const OrdersView = createToken<ViewReader>("orders-view");
    const BillingView = createToken<ViewReader>("billing-view");
    @Module()
    @UseLayer({ token: OrdersView, use: ViewReader })
    class Orders {
      static configure(options: LazyOptions<Options>) {
        return { module: Orders, options };
      }
    }
    @Module()
    @UseLayer({ token: BillingView, use: ViewReader })
    class Billing {
      static configure(options: LazyOptions<Options>) {
        return { module: Billing, options };
      }
    }
    @Module()
    @UseModule(Orders.configure({ name: "orders" }))
    @UseModule(Billing.configure({ name: "billing" }))
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(yield* invoke(() => context.get(OrdersView).view())).toEqual({
          config: [{ name: "orders" }],
          module: Orders,
        });
        expect(yield* invoke(() => context.get(BillingView).view())).toEqual({
          config: [{ name: "billing" }],
          module: Billing,
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("binds a module's facts for its init, start, ready and execute hooks", async () => {
    const calls: string[] = [];
    @Module()
    @UseLayer(GatewayService)
    class Root extends recording(calls) {}
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["sent init", "sent start", "sent ready", "sent execute"]);
  });

  it("makes a module with onStartupInit a pre-init demand that an init hook cannot satisfy", async () => {
    const calls: string[] = [];
    @Module()
    class Root {
      onStartupInit(_module: unknown, context: ApplicationHookContext) {
        calls.push("init");
        context.useLayer(GatewayService);
      }
    }
    serviceFacts(Root, GatewayService);
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Root.onStartupInit requires pre-init provider GatewayService; a provider declared in an init hook cannot satisfy a pre-init dependency",
    );
    expect(calls).toEqual([]);
  });

  it("binds a class registered through DIContainer and rejects an inaccessible dependency", async () => {
    const observed: unknown[] = [];
    @Module()
    @UseLayer(SecretService)
    class Vault {}
    @Module()
    @UseModule(Vault)
    class Child {}
    @Module()
    @UseModule(Child)
    @UseLayer(GatewayService)
    class Root {
      onStartupStart(_config: unknown, context: ApplicationHookContext) {
        const container = context.get(DIContainer);
        return Effect.gen(function* () {
          yield* container.register({ token: PaymentService, use: PaymentService });
          observed.push(yield* invoke(() => context.get(PaymentService).gateway()));
          const rejected = yield* Effect.exit(container.register({ token: Locked, use: Locked }));
          observed.push(rejected);
          // The failed registration is rolled back.
          try {
            context.get(Locked);
            observed.push("registered");
          } catch (error) {
            observed.push(error);
          }
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(observed[0]).toBeInstanceOf(GatewayService);
    expect(String(observed[1])).toContain("Root cannot access provider: SecretService");
    expect(String(observed[2])).toContain("Missing provider: Locked");
  });

  it("keeps instances and bindings separate for two applications of one root", async () => {
    const contexts: ApplicationHookContext[] = [];
    const releases: Array<() => void> = [];
    const notifications: Array<() => void> = [];
    const ready = [0, 1].map(() => new Promise<void>((resolve) => notifications.push(resolve)));
    @Module()
    @UseLayer(Sequenced)
    @UseLayer(Identified)
    class Root {
      onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        contexts.push(context);
        const wait = new Promise<void>((resolve) => {
          releases.push(resolve);
        });
        notifications[contexts.length - 1]!();
        return wait;
      }
    }
    const first = Effect.runPromise(createApplication(Root));
    await ready[0];
    const second = Effect.runPromise(createApplication(Root));
    try {
      await ready[1];
      const [firstContext, secondContext] = contexts;
      expect(firstContext!.get(Sequenced)).not.toBe(secondContext!.get(Sequenced));
      expect(await run(() => firstContext!.get(Identified).read())).toBe(
        firstContext!.get(Sequenced).id,
      );
      expect(await run(() => secondContext!.get(Identified).read())).toBe(
        secondContext!.get(Sequenced).id,
      );
      releases[0]!();
      await first;
      const sequenced = secondContext!.get(Sequenced);
      expect(await run(() => secondContext!.get(Identified).read())).toBe(sequenced.id);
    } finally {
      releases.forEach((release) => release());
      await Promise.all([first, second]);
    }
  });

  it("releases acquired resources once and runs no start, ready or execute hook when startup fails", async () => {
    const calls: string[] = [];
    @Module()
    @UseLayer({
      token: GatewayService,
      *use() {
        calls.push("acquire");
        return new GatewayService();
      },
      dispose: () => {
        calls.push("release");
      },
    })
    @UseLayer(PaymentService)
    // Checkout needs AbstractPayment, which nothing provides: the combined plan fails after init.
    @UseLayer(Checkout)
    class Root extends recording(calls) {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Missing provider: AbstractPayment",
    );
    expect(calls).toEqual(["acquire", "sent init", "release"]);
  });

  it("reports a provider cycle through facts", async () => {
    const hooks: string[] = [];
    @Module()
    @UseLayer(Left)
    @UseLayer(Right)
    class Root extends counting(hooks) {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      /Provider cycle: (Left -> Right -> Left|Right -> Left -> Right)/,
    );
    expect(hooks).toEqual([]);
  });

  it("binds overlapping method and service-key dependencies once in order", async () => {
    const acquired: string[] = [];
    @Module()
    @UseLayer({
      token: MethodDependency,
      *use() {
        acquired.push("method");
        return "method";
      },
    })
    @UseLayer({
      token: FactDependency,
      *use() {
        acquired.push("fact");
        return new FactDependency("fact");
      },
    })
    @UseLayer(Mixed)
    class Root {
      *onApplicationExecute(_config: unknown, context: ApplicationHookContext) {
        expect(acquired).toEqual(["method", "fact"]);
        const mixed = context.get(Mixed);
        expect(mixed.label()).toBe("method:mixed");
        const fact = context.get(FactDependency);
        expect(mixed.methodFact()).toBe(fact);
        expect(yield* invoke(() => mixed.fact())).toBe(fact);
        expect(fact.label).toBe("fact");
        expect(acquired).toEqual(["method", "fact"]);
      }
    }
    const definition = createModuleRuntime().composer.compose(Root, metadata.snapshot());
    const plan = definition.providers.find(({ provider: { token } }) => token === Mixed);
    expect(plan?.dependencies).toEqual([MethodDependency, FactDependency]);
    await Effect.runPromise(createApplication(Root));
  });
});
