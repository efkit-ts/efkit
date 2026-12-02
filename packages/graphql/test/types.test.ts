import { Schema } from "effect";
import { expect, expectTypeOf, it } from "vitest";
import type { GraphqlContext } from "../src/index.js";
import { Payload, Query } from "../src/index.js";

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
