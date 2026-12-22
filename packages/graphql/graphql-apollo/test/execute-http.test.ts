import { ApolloServer } from "@apollo/server";
import { buildSchema } from "graphql";
import { Buffer } from "node:buffer";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, expect, it } from "vitest";
import { executeHttp } from "../src/services/execute-http.js";

const apollo = new ApolloServer<{ signal: AbortSignal }>({
  schema: buildSchema("type Query { apollo: String }"),
  rootValue: { apollo: "apollo" },
});
beforeAll(() => apollo.start());
afterAll(() => apollo.stop());

const post = (encoding: string, body: BodyInit) =>
  executeHttp(
    apollo,
    new Request("http://localhost/graphql", {
      method: "POST",
      headers: { "content-type": "application/json", "content-encoding": encoding },
      body,
    }),
  );

it.each([
  ["gzip", gzipSync],
  ["deflate", deflateSync],
  ["br", brotliCompressSync],
] as const)("decompresses a %s request body", async (encoding, compress) => {
  const response = await post(
    encoding,
    new Uint8Array(compress(Buffer.from(JSON.stringify({ query: "{ apollo }" })))),
  );
  expect(await response.json()).toEqual({ data: { apollo: "apollo" } });
});

it("answers 400 for a corrupt compressed body and 413 when it inflates past the limit", async () => {
  expect((await post("gzip", "invalid gzip")).status).toBe(400);
  const oversized = gzipSync(JSON.stringify({ query: "x".repeat(1_048_576) }));
  expect((await post("gzip", new Uint8Array(oversized))).status).toBe(413);
});
