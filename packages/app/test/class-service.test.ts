import type { ApplicationHookContext } from "@effex/core/contracts";
import {
  DIContainer,
  Module,
  ModuleInfo,
  SettingsService,
  UseLayer,
  UseModule,
  createModuleRuntime,
  createToken,
  invoke,
  serviceKey,
} from "@effex/core";
import { defineInjection, metadata, methodDependency } from "@effex/core/extension";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { bootstrap } from "../src/host.js";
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

const ConstructorDependency = createToken<string>("mixed-constructor");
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

@defineInjection(() => [ConstructorDependency])
class Mixed {
  constructor(readonly constructorDependency: string) {}

  @tag()
  label(): string {
    return "mixed";
  }

  *fact() {
    const dependency = yield* serviceKey(FactDependency, this);
    return dependency.label;
  }
}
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
  it("binds each dependency once, to the instance app.get returns, at three levels", async () => {
    @Module()
    @UseLayer(GatewayService)
    class GatewayModule {}
    @Module()
    @UseModule(GatewayModule)
    @UseLayer(PaymentService)
    class PaymentModule {}
    @Module()
    @UseModule(PaymentModule)
    @UseLayer(OrderService)
    class OrderModule {}
    const app = await bootstrap(OrderModule);
    try {
      const order = app.get(OrderService);
      const payment = app.get(PaymentService);
      const gateway = app.get(GatewayService);
      expect(await run(() => order.payment())).toBe(payment);
      expect(await run(() => payment.gateway())).toBe(gateway);
      expect(await run(() => order.place("42"))).toBe("sent 42");
    } finally {
      await app.shutdown();
    }
  });

  it("rejects a missing dependency before any start, ready or execute hook runs", async () => {
    const hooks: string[] = [];
    @Module()
    @UseLayer(PaymentService)
    class Root extends counting(hooks) {}
    await expect(bootstrap(Root)).rejects.toThrow("Missing provider: GatewayService");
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
    await expect(bootstrap(Root)).rejects.toThrow(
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
    await expect(bootstrap(Parent)).rejects.toThrow(
      "LeafModule cannot access provider: GatewayService",
    );
    @Module()
    @UseModule(GatewayModule)
    class MiddleModule {}
    @Module()
    @UseModule(MiddleModule)
    @UseLayer(Leaf)
    class Grandparent {}
    await expect(bootstrap(Grandparent)).rejects.toThrow(
      "Grandparent cannot access provider: GatewayService",
    );
    @Module()
    @UseModule(MiddleModule)
    @UseModule(GatewayModule)
    @UseLayer(Leaf)
    class Direct {}
    const app = await bootstrap(Direct);
    try {
      expect(await run(() => app.get(Leaf).gateway())).toBe(app.get(GatewayService));
    } finally {
      await app.shutdown();
    }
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
    await expect(bootstrap(Unshared)).rejects.toThrow(
      "LeafModule cannot access provider: GatewayService",
    );
    @Module()
    @UseModule(GatewayModule, { shared: true })
    @UseModule(LeafModule)
    class Shared {}
    const shared = await bootstrap(Shared);
    try {
      expect(await run(() => shared.get(Leaf).gateway())).toBe(shared.get(GatewayService));
    } finally {
      await shared.shutdown();
    }
    @Module({ visibility: "global" })
    @UseLayer(GatewayService)
    class GlobalGateway {}
    @Module()
    @UseLayer(Leaf)
    class GlobalLeaf {}
    @Module()
    @UseModule(GlobalGateway)
    @UseModule(GlobalLeaf)
    class GlobalRoot {}
    const global = await bootstrap(GlobalRoot);
    try {
      expect(await run(() => global.get(Leaf).gateway())).toBe(global.get(GatewayService));
    } finally {
      await global.shutdown();
    }
  });

  it("binds inherited facts for a subclass and reads a useClass implementation's facts", async () => {
    @Module()
    @UseLayer(GatewayService)
    @UseLayer(ExtendedPayment)
    @UseLayer({ token: AbstractPayment, useClass: SqlPayment })
    @UseLayer(Checkout)
    class Root {}
    const app = await bootstrap(Root);
    try {
      const definition = createModuleRuntime().composer.compose(Root, metadata.snapshot());
      const plan = definition.providers.find(({ provider }) => provider.token === ExtendedPayment);
      expect(plan?.dependencies).toEqual([GatewayService]);
      expect(await run(() => app.get(ExtendedPayment).twice("1"))).toBe("sent 1+sent 1");
      const payment = app.get(AbstractPayment);
      expect(payment).toBeInstanceOf(SqlPayment);
      expect(await run(() => payment.charge("2"))).toBe("sent 2");
      expect(await run(() => app.get(Checkout).pay("3"))).toBe("sent 3");
    } finally {
      await app.shutdown();
    }
  });

  it("leaves a factory-produced instance unbound, so its calls read the Effect context", async () => {
    @Module()
    @UseLayer({ token: PaymentService, useFactory: () => new PaymentService() })
    class Root {}
    const app = await bootstrap(Root);
    try {
      const payment = app.get(PaymentService);
      const charge = () => invoke(() => payment.charge("1"));
      await expect(Effect.runPromise(charge())).rejects.toThrow("Service not found");
      const provide = Effect.provideService(serviceKey(GatewayService), new GatewayService());
      expect(await Effect.runPromise(charge().pipe(provide))).toBe("sent 1");
    } finally {
      await app.shutdown();
    }
  });

  it("resolves built-ins to the owning module's view", async () => {
    interface Options {
      readonly name: string;
    }
    const OrdersView = createToken<ViewReader>("orders-view");
    const BillingView = createToken<ViewReader>("billing-view");
    @Module()
    @UseLayer({ token: OrdersView, useClass: ViewReader })
    class Orders {
      static configure(factory: () => Options) {
        return { module: Orders, factory };
      }
    }
    @Module()
    @UseLayer({ token: BillingView, useClass: ViewReader })
    class Billing {
      static configure(factory: () => Options) {
        return { module: Billing, factory };
      }
    }
    @Module()
    @UseModule(Orders.configure(() => ({ name: "orders" })))
    @UseModule(Billing.configure(() => ({ name: "billing" })))
    class Root {}
    const app = await bootstrap(Root);
    try {
      expect(await run(() => app.get(OrdersView).view())).toEqual({
        config: [{ name: "orders" }],
        module: Orders,
      });
      expect(await run(() => app.get(BillingView).view())).toEqual({
        config: [{ name: "billing" }],
        module: Billing,
      });
    } finally {
      await app.shutdown();
    }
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
    await expect(bootstrap(Root)).rejects.toThrow(
      "Root.onStartupInit constructor requires pre-init provider GatewayService; a provider declared in an init hook cannot satisfy a pre-init dependency",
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
          yield* container.register({ token: PaymentService, useClass: PaymentService });
          observed.push(yield* invoke(() => context.get(PaymentService).gateway()));
          const rejected = yield* Effect.exit(
            container.register({ token: Locked, useClass: Locked }),
          );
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
    const app = await bootstrap(Root);
    await app.shutdown();
    expect(observed[0]).toBeInstanceOf(GatewayService);
    expect(String(observed[1])).toContain("Root cannot access provider: SecretService");
    expect(String(observed[2])).toContain("Missing provider: Locked");
  });

  it("keeps instances and bindings separate for two applications of one root", async () => {
    @Module()
    @UseLayer(Sequenced)
    @UseLayer(Identified)
    class Root {}
    const first = await bootstrap(Root);
    const second = await bootstrap(Root);
    try {
      expect(first.get(Sequenced)).not.toBe(second.get(Sequenced));
      expect(await run(() => first.get(Identified).read())).toBe(first.get(Sequenced).id);
      expect(await run(() => second.get(Identified).read())).toBe(second.get(Sequenced).id);
    } finally {
      await first.shutdown();
    }
    try {
      const sequenced = second.get(Sequenced);
      expect(await run(() => second.get(Identified).read())).toBe(sequenced.id);
    } finally {
      await second.shutdown();
    }
  });

  it("releases acquired resources once and runs no start, ready or execute hook when startup fails", async () => {
    const calls: string[] = [];
    @Module()
    @UseLayer({
      token: GatewayService,
      useFactory: () => {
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
    await expect(bootstrap(Root)).rejects.toThrow("Missing provider: AbstractPayment");
    expect(calls).toEqual(["acquire", "sent init", "release"]);
  });

  it("reports a provider cycle through facts", async () => {
    const hooks: string[] = [];
    @Module()
    @UseLayer(Left)
    @UseLayer(Right)
    class Root extends counting(hooks) {}
    await expect(bootstrap(Root)).rejects.toThrow(
      /Provider cycle: (Left -> Right -> Left|Right -> Left -> Right)/,
    );
    expect(hooks).toEqual([]);
  });

  it("keeps constructor parameters, method-decorator bindings and facts in order", async () => {
    const acquired: string[] = [];
    const provider = (token: typeof ConstructorDependency, label: string) => ({
      token,
      useFactory: () => {
        acquired.push(label);
        return label;
      },
    });
    @Module()
    @UseLayer(provider(ConstructorDependency, "constructor"))
    @UseLayer(provider(MethodDependency, "method"))
    @UseLayer({
      token: FactDependency,
      useFactory: () => {
        acquired.push("fact");
        return new FactDependency("fact");
      },
    })
    @UseLayer(Mixed)
    class Root {}
    const definition = createModuleRuntime().composer.compose(Root, metadata.snapshot());
    const plan = definition.providers.find(({ provider: { token } }) => token === Mixed);
    expect(plan?.dependencies).toEqual([ConstructorDependency, MethodDependency, FactDependency]);
    const app = await bootstrap(Root);
    try {
      expect(acquired).toEqual(["constructor", "method", "fact"]);
      const mixed = app.get(Mixed);
      expect(mixed.constructorDependency).toBe("constructor");
      expect(mixed.label()).toBe("method:mixed");
      expect(await run(() => mixed.fact())).toBe("fact");
    } finally {
      await app.shutdown();
    }
  });
});
