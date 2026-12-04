import { expectTypeOf } from "@effect/vitest";
import { Context, Effect } from "effect";
import { describe, expect, it } from "vitest";
import { invoke, serviceKey } from "../src/index.js";
import { serviceBindings } from "../src/runtime/service-bindings.js";

class Gateway {
  send(id: string): string {
    return `sent ${id}`;
  }
}

/** Source form: the unbound key reads the Effect context. */
class Payment {
  *charge(id: string) {
    const gateway = yield* serviceKey(Gateway);
    return gateway.send(id);
  }
  chargeEffect(id: string) {
    return Effect.gen(function* () {
      const gateway = yield* serviceKey(Gateway);
      return gateway.send(id);
    });
  }
}

/** The compiler-emitted form: the receiver is passed explicitly. */
class BoundPayment {
  *charge(id: string) {
    const gateway = yield* serviceKey(Gateway, this);
    return gateway.send(id);
  }
  chargeEffect(id: string) {
    return Effect.gen({ self: this }, function* () {
      const gateway = yield* serviceKey(Gateway, this);
      return gateway.send(id);
    });
  }
}

abstract class Repository {
  abstract read(): string;
}

function* yieldStar<T>(iterable: Iterable<never, T>): Generator<never, T, never> {
  return yield* iterable;
}

function named() {
  return class Named {};
}

describe("serviceKey", () => {
  it("returns a provided fake through yield* in Effect.gen and in a generator run by invoke", async () => {
    const fake = new Gateway();
    const provide = Effect.provideService(serviceKey(Gateway), fake);
    const payment = new Payment();
    expect(await Effect.runPromise(payment.chargeEffect("42").pipe(provide))).toBe("sent 42");
    expect(Effect.runSync(invoke(() => payment.charge("7")).pipe(provide))).toBe("sent 7");
    await expect(Effect.runPromise(payment.chargeEffect("1"))).rejects.toThrow();
  });

  it("returns the bound value of a receiver without a yielded step", async () => {
    const fake = new Gateway();
    const bound = new BoundPayment();
    serviceBindings.bind(bound, Gateway, fake);
    const step = bound.charge("7").next();
    expect(step.done).toBe(true);
    expect(step.value).toBe("sent 7");
    expect(await Effect.runPromise(bound.chargeEffect("9"))).toBe("sent 9");
    expect(Effect.runSync(invoke(() => bound.charge("11")))).toBe("sent 11");
  });

  it("reuses one frozen iterable and iterator per binding", () => {
    const bound = new BoundPayment();
    serviceBindings.bind(bound, Gateway, new Gateway());
    const first = serviceKey(Gateway, bound);
    expect(serviceKey(Gateway, bound)).toBe(first);
    expect(Object.isFrozen(first)).toBe(true);
    const iterator = first[Symbol.iterator]();
    expect(first[Symbol.iterator]()).toBe(iterator);
    expect(Object.isFrozen(iterator)).toBe(true);
    const result = iterator.next();
    expect(result.done).toBe(true);
    expect(result.value).toBeInstanceOf(Gateway);
    expect(iterator.next()).toBe(result);
    expect(Object.isFrozen(result)).toBe(true);
    serviceBindings.bind(bound, Gateway, new Gateway());
    expect(serviceKey(Gateway, bound)).not.toBe(first);
  });

  it("falls back to the Effect context for a receiver without a binding", async () => {
    const unbound = new Payment();
    const plain = serviceKey(Gateway);
    expect(serviceKey(Gateway, unbound)).toBe(plain);
    expect(serviceKey(Gateway, undefined)).toBe(plain);
    const receiver: unknown = "not an instance";
    expect(serviceKey(Gateway, receiver)).toBe(plain);
    const provide = Effect.provideService(plain, new Gateway());
    expect(await Effect.runPromise(unbound.chargeEffect("3").pipe(provide))).toBe("sent 3");
    expect(Effect.runSync(invoke(() => unbound.charge("4")).pipe(provide))).toBe("sent 4");
  });

  it("keys classes by identity, not by name, and accepts abstract classes", () => {
    const first = named();
    const second = named();
    expect(first.name).toBe(second.name);
    expect(serviceKey(first)).not.toBe(serviceKey(second));
    expect(serviceKey(first).key).not.toBe(serviceKey(second).key);
    expect(serviceKey(first)).toBe(serviceKey(first));
    expect(serviceKey(first).key).toMatch(/^efkit\/class-service\/Named#\d+$/);
    expect(serviceKey(Repository).key).toMatch(/^efkit\/class-service\/Repository#\d+$/);
  });

  it("rejects non-class input and native Effect keys", () => {
    class Native extends Context.Service<Native, string>()("test/service-key/native") {}
    const key = Context.Service<never, string>("test/service-key/plain");
    const native: unknown = Native;
    const plain: unknown = key;
    const invalid: readonly unknown[] = ["Gateway", {}, undefined, null, native, plain];
    for (const token of invalid) {
      // @ts-expect-error Only classes and abstract classes are valid tokens.
      expect(() => serviceKey(token)).toThrow(TypeError);
    }
    // @ts-expect-error Only classes and abstract classes are valid tokens.
    expect(() => serviceKey(native)).toThrow(/yield the native Effect service key directly/);
    // @ts-expect-error Only classes and abstract classes are valid tokens.
    expect(() => serviceKey(plain)).toThrow(/yield the native Effect service key directly/);
  });

  it("types yield* as the instance and adds no Effect requirement", () => {
    class Counter {
      value = 1;
    }
    class Handler {
      *handle() {
        const counter = yield* serviceKey(Counter, this);
        expectTypeOf(counter).toEqualTypeOf<Counter>();
        return counter.value;
      }
      *plain() {
        const counter = yield* serviceKey(Counter);
        expectTypeOf(counter).toEqualTypeOf<Counter>();
        return counter.value;
      }
      effect() {
        return Effect.gen(function* () {
          const counter = yield* serviceKey(Counter);
          expectTypeOf(counter).toEqualTypeOf<Counter>();
          return counter.value;
        });
      }
    }
    const handler = new Handler();
    expectTypeOf(handler.effect()).toEqualTypeOf<Effect.Effect<number, never, never>>();
    const run = () => Effect.runPromise(handler.effect());
    expectTypeOf<ReturnType<typeof run>>().toEqualTypeOf<Promise<number>>();
    expectTypeOf(invoke(() => handler.handle())).toEqualTypeOf<
      Effect.Effect<number, unknown, never>
    >();
    expectTypeOf(invoke(() => handler.plain())).toEqualTypeOf<
      Effect.Effect<number, unknown, never>
    >();
    expectTypeOf(yieldStar(serviceKey(Repository, {}))).toEqualTypeOf<
      Generator<never, Repository, never>
    >();
    expectTypeOf(serviceKey(Repository, {})).toEqualTypeOf<Iterable<never, Repository>>();
  });
});
