import { Effect, Schema, Stream } from "effect";
import { expect, expectTypeOf, it } from "vitest";
import type { GraphqlContext } from "../src/index.js";
import { Payload, Query, Subscription } from "../src/index.js";

it("keeps GraphQL payload and response types tied to their schemas", () => {
  const input = Schema.Struct({ name: Schema.String });
  const output = Schema.Struct({ greeting: Schema.String });
  @Query(output)
  @Payload(input)
  class Hello {
    handle(context: GraphqlContext<typeof input.Type>) {
      return { greeting: context.payload.name };
    }
  }
  expectTypeOf<ReturnType<Hello["handle"]>>().toEqualTypeOf<{ greeting: string }>();
  // @ts-expect-error The response must match its Effect schema.
  @Query(output)
  class WrongResponse {
    handle() {
      return 1;
    }
  }
  // @ts-expect-error The handler must accept the decoded payload.
  @Payload(input)
  class WrongPayload {
    handle(_context: GraphqlContext<{ count: number }>) {}
  }
  expect(WrongResponse).toBeDefined();
  expect(WrongPayload).toBeDefined();
});

it("requires a stream of decoded response items", () => {
  const input = Schema.Struct({ start: Schema.Number });
  const output = Schema.Struct({ count: Schema.FiniteFromString });
  @Subscription(output)
  @Payload(input)
  class TickHandler {
    handle({ payload }: GraphqlContext<typeof input.Type>) {
      return Stream.make({ count: payload.start });
    }
  }
  @Subscription(output)
  class EffectTicks {
    *handle() {
      return yield* Effect.succeed(Stream.make({ count: 1 }));
    }
  }
  // @ts-expect-error An item is not a subscription result.
  @Subscription(output)
  class Unary {
    handle() {
      return { count: 1 };
    }
  }
  // @ts-expect-error Producers emit decoded, not encoded, values.
  @Subscription(output)
  class WrongItem {
    async handle() {
      return Stream.make({ count: "1" });
    }
  }
  expect([TickHandler, EffectTicks, Unary, WrongItem]).toHaveLength(4);
});
