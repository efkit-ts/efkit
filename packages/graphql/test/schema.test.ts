import { metadata } from "@efkit/core/extension";
import { Schema, Stream } from "effect";
import { buildSchema, print, validateSchema } from "graphql";
import { expect, it } from "vitest";
import {
  GraphqlOperation,
  Payload,
  Query,
  Response,
  Subscription,
  compileGraphqlSchema,
} from "../src/index.js";

class Owner {}

it("compiles Effect schemas into GraphQL input and output AST", () => {
  const User = Schema.Struct({
    name: Schema.String,
    age: Schema.optional(Schema.Finite),
    active: Schema.Boolean,
    tags: Schema.Array(Schema.String),
    note: Schema.NullOr(Schema.String),
  }).annotate({ identifier: "User" });
  const Input = Schema.Struct({ name: Schema.String }).annotate({ identifier: "Lookup" });
  @Query(User)
  @Payload(Input)
  class GetUserResolver {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  const document = compileGraphqlSchema([{ owner: Owner, handlers: [GetUserResolver] }], metadata);
  expect(print(document)).toBe(`type Query {
  GetUser(input: LookupInput!): User!
}

type User {
  name: String!
  age: Float
  active: Boolean!
  tags: [String!]!
  note: String
}

input LookupInput {
  name: String!
}`);
});

it("preserves class identifiers, transformations and recursive references", () => {
  class User extends Schema.Class<User>("User")({ name: Schema.String }) {}
  interface NodeValue {
    readonly value: number;
    readonly children: readonly NodeValue[];
  }
  interface EncodedNode {
    readonly value: string;
    readonly children: readonly EncodedNode[];
  }
  const Node: Schema.Codec<NodeValue, EncodedNode> = Schema.Struct({
    value: Schema.FiniteFromString,
    children: Schema.Array(Schema.suspend(() => Node)),
  }).annotate({ identifier: "Node" });
  @Query(User)
  class GetUserHandler {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  @Query(Node)
  class GetNodeHandler {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  const document = compileGraphqlSchema(
    [{ owner: Owner, handlers: [GetUserHandler, GetNodeHandler] }],
    metadata,
  );
  expect(print(document)).toContain("GetUser: User!");
  expect(print(document)).toContain("value: String!");
  expect(print(document)).toContain("children: [Node!]!");
});

it("rejects unsupported shapes and conflicting names", () => {
  const union = Schema.Union([Schema.String, Schema.Boolean]);
  @Query(union)
  class UnsupportedHandler {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  expect(() =>
    compileGraphqlSchema([{ owner: Owner, handlers: [UnsupportedHandler] }], metadata),
  ).toThrow("Unsupported GraphQL union");
  const first = Schema.Struct({ one: Schema.String }).annotate({ identifier: "Shared" });
  const second = Schema.Struct({ two: Schema.String }).annotate({ identifier: "Shared" });
  @Query(first)
  class FirstHandler {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  @Query(second)
  class SecondHandler {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  expect(() =>
    compileGraphqlSchema([{ owner: Owner, handlers: [FirstHandler, SecondHandler] }], metadata),
  ).toThrow("Conflicting GraphQL type Shared");
});

it("keeps input and output types distinct when the model name already ends in Input", () => {
  const model = Schema.Struct({ value: Schema.String }).annotate({ identifier: "ThingInput" });
  @Query(model)
  @Payload(model)
  class EchoHandler {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  const result = print(compileGraphqlSchema([{ owner: Owner, handlers: [EchoHandler] }], metadata));
  expect(result).toContain("Echo(input: ThingInputInput!): ThingInput!");
  expect(result).toContain("input ThingInputInput");
});

it("handles an annotated nullable schema", () => {
  const nullable = Schema.NullOr(Schema.String).annotate({ identifier: "OptionalText" });
  @Query(nullable)
  class FindHandler {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  const result = print(compileGraphqlSchema([{ owner: Owner, handlers: [FindHandler] }], metadata));
  expect(result).toContain("Find: String");
  expect(result).not.toContain("Find: String!");
});

it("names an anonymous recursive root from its operation", () => {
  interface Tree {
    readonly children: readonly Tree[];
  }
  const tree: Schema.Codec<Tree> = Schema.Struct({
    children: Schema.Array(Schema.suspend(() => tree)),
  });
  @Query(tree)
  class GetTreeResolver {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  const result = print(
    compileGraphqlSchema([{ owner: Owner, handlers: [GetTreeResolver] }], metadata),
  );
  expect(result).toContain("GetTree: GetTreeResult!");
  expect(result).toContain("children: [GetTreeResult!]!");
});

it.each([
  ["record", Schema.Record(Schema.String, Schema.String), "record"],
  ["tuple", Schema.Tuple([Schema.String, Schema.String]), "tuple"],
  ["bigint", Schema.BigInt, "BigInt"],
  ["literal", Schema.Literal("fixed"), "Literal"],
])("rejects unsupported %s wire shapes", (_label, model, message) => {
  @Query(model)
  class UnsupportedHandler {
    handle(): never {
      throw new Error("Not executed");
    }
  }
  expect(() =>
    compileGraphqlSchema([{ owner: Owner, handlers: [UnsupportedHandler] }], metadata),
  ).toThrow(message);
});

it("compiles subscription items alongside queries and mutations but still requires a query", () => {
  @Query(Schema.String, { name: "ticks" })
  class QueryTicks {
    handle() {
      return "ready";
    }
  }
  @GraphqlOperation({ kind: "mutation", name: "save" })
  @Response(Schema.String)
  class SaveHandler {
    handle() {
      return "saved";
    }
  }
  const input = Schema.Struct({ start: Schema.FiniteFromString }).annotate({ identifier: "Tick" });
  const output = Schema.Struct({ count: Schema.FiniteFromString }).annotate({ identifier: "Tick" });
  @Subscription(output, { name: "ticks" })
  @Payload(input)
  class TickHandler {
    handle() {
      return Stream.make({ count: 1 });
    }
  }
  const compile = (...handlers: (typeof QueryTicks | typeof SaveHandler | typeof TickHandler)[]) =>
    print(compileGraphqlSchema([{ owner: Owner, handlers }], metadata));
  const sdl = compile(QueryTicks, SaveHandler, TickHandler);
  expect(validateSchema(buildSchema(sdl))).toEqual([]);
  expect(sdl).toContain("type Query {\n  ticks: String!");
  expect(sdl).toContain("type Mutation {\n  save: String!");
  expect(sdl).toContain("type Subscription {\n  ticks(input: TickInput!): Tick!");
  expect(sdl).toContain("count: String!");
  expect(sdl).toContain("start: String!");
  expect(compile(QueryTicks, SaveHandler)).not.toContain("type Subscription");
  expect(() => compile(SaveHandler, TickHandler)).toThrow("requires at least one query");
  expect(() => compile(QueryTicks, TickHandler, TickHandler)).toThrow(
    "Multiple GraphQL handlers for subscription:ticks",
  );
});
