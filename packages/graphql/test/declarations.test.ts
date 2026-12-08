import { metadata } from "@efkit/core/extension";
import { EventModule, eventName } from "@efkit/events";
import { schemaMetadata } from "@efkit/schema";
import { Schema, Stream } from "effect";
import { describe, expect, it } from "vitest";
import { Payload, Query, Response, Subscription, graphqlDeclaration } from "../src/index.js";

describe("schema-driven GraphQL declarations", () => {
  const model = Schema.Struct({ name: Schema.String });

  it.each(["Resolver", "Handler", "Processor", "Controller"])(
    "derives an operation name without the %s suffix",
    (suffix) => {
      const target = {
        [`GetUser${suffix}`]: class {
          handle(): never {
            throw new Error("Not executed");
          }
        },
      }[`GetUser${suffix}`]!;
      Query(model)(target);
      expect(metadata.get(graphqlDeclaration, target)).toEqual({ kind: "query", name: "GetUser" });
      expect(metadata.get(schemaMetadata.responses, target)).toEqual([{ model }]);
      expect(eventName(EventModule.getEvent(target)!)).toBe("graphql:query.GetUser");
    },
  );

  it("uses explicit names and preserves input and output schemas", () => {
    @Query(model, { name: "LookupUser" })
    @Payload(model)
    class GetUserResolver {
      handle(): never {
        throw new Error("Not executed");
      }
    }
    expect(metadata.get(graphqlDeclaration, GetUserResolver)).toEqual({
      kind: "query",
      name: "LookupUser",
    });
    expect(metadata.get(schemaMetadata.payload, GetUserResolver)).toBe(model);
    expect(metadata.get(schemaMetadata.responses, GetUserResolver)).toEqual([{ model }]);
  });

  it("rejects invalid names and duplicate schemas", () => {
    class Handler {
      handle(): never {
        throw new Error("Not executed");
      }
    }
    expect(() => Query(model)(Handler)).toThrow("Invalid GraphQL");
    expect(() => Query(model, { name: "__reserved" })(Handler)).toThrow("Invalid GraphQL");
    Payload(model)(Handler);
    expect(() => Payload(model)(Handler)).toThrow("already has a payload");
    Response(model)(Handler);
    expect(() => Response(model)(Handler)).toThrow("Response already declared");
  });

  it("declares subscriptions with the inferred name and item schema", () => {
    @Subscription(model)
    class UpdatesController {
      handle() {
        return Stream.make({ name: "Ada" });
      }
    }
    expect(metadata.get(graphqlDeclaration, UpdatesController)).toEqual({
      kind: "subscription",
      name: "Updates",
    });
    expect(metadata.get(schemaMetadata.responses, UpdatesController)).toEqual([{ model }]);
    expect(eventName(EventModule.getEvent(UpdatesController)!)).toBe(
      "graphql:subscription.Updates",
    );
  });
});
