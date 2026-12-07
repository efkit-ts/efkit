import type { ApplicationContext, Token } from "@efkit/core/contracts";
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { createDecorator, lazy } from "@efkit/core/extension";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { createApplication } from "../src/index.js";

class Settings {
  n = 3;
}

const check = (options: { n: number }): { n: number } => {
  if (typeof options.n !== "number") {
    throw new TypeError("n required");
  }
  return options;
};

const UseNamed = createDecorator<{ n: number }, { readonly token: Token<{ n: number }> }>({
  name: "UseNamed",
  input: "statics-first",
  check,
  decorate: (options, { token }) => [
    UseLayer({
      token,
      *use() {
        return yield* options;
      },
    }),
  ],
});

const Fixed = createToken<{ n: number }>("fixed");
const UseDefaulted = createDecorator<{ n: number }>({
  name: "UseDefaulted",
  input: "options-first",
  defaults: { n: 1 },
  decorate: (options) => [
    UseLayer({
      token: Fixed,
      *use() {
        return yield* options;
      },
    }),
  ],
});

const Required = createDecorator<{ n: number }, undefined>({
  name: "UseRequired",
  input: "options-first",
  decorate: (options) => [
    UseLayer({
      token: Fixed,
      *use() {
        return yield* options;
      },
    }),
  ],
});

describe("createDecorator", () => {
  it("resolves a value and a generator that reads a provider", async () => {
    const Value = createToken<{ n: number }>("value");
    const LazyValue = createToken<{ n: number }>("lazy-value");
    @Module()
    @UseLayer(Settings)
    @UseNamed({ token: Value }, { n: 2 })
    @UseNamed({ token: LazyValue }, function* () {
      return { n: (yield* serviceKey(Settings)).n + 1 };
    })
    class Root {
      onApplicationExecute(_module: unknown, context: ApplicationContext) {
        expect(context.get(Value)).toEqual({ n: 2 });
        expect(context.get(LazyValue)).toEqual({ n: 4 });
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("checks a value at decoration and a generator at bootstrap", async () => {
    const Value = createToken<{ n: number }>("value");
    expect(() => UseNamed({ token: Value }, { n: "2" as never })).toThrow(
      new TypeError("n required"),
    );
    @Module()
    @UseNamed({ token: Value }, function* () {
      return { n: "2" as never };
    })
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(TypeError);
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow("n required");
  });

  it("applies defaults and rejects omitted options on a decorator without them", async () => {
    const Value = createToken<{ n: number }>("value");
    @Module()
    @UseDefaulted()
    @UseNamed({ token: Value }, { n: 5 })
    class Root {
      onApplicationExecute(_module: unknown, context: ApplicationContext) {
        expect(context.get(Fixed)).toEqual({ n: 1 });
        expect(context.get(Value)).toEqual({ n: 5 });
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(() => Required()).toThrow("UseRequired requires options");
  });

  it("runs a nested handle inside a factory", async () => {
    const Value = createToken<{ n: number }>("value");
    @Module()
    @UseLayer(Settings)
    @UseNamed(
      { token: Value },
      lazy(function* () {
        return { n: (yield* serviceKey(Settings)).n * 2 };
      }),
    )
    class Root {
      onApplicationExecute(_module: unknown, context: ApplicationContext) {
        expect(context.get(Value)).toEqual({ n: 6 });
      }
    }
    await Effect.runPromise(createApplication(Root));
  });
});
