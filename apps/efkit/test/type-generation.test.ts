import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { Module } from "@efkit/core";
import { Payload, Query, UseGraphql } from "@efkit/graphql";
import { yoga } from "@efkit/graphql-yoga";
import { UseSchemaCli } from "@efkit/schema-cli";
import { Effect, Schema } from "effect";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { platformServices } from "#test-platform";
import type { TypeGenerationInput } from "../src/contracts/dtos/type-generation.dto.js";
import { asyncApiTypes } from "../src/infrastructure/schemas/services/asyncapi-types.service.js";
import { DefaultTypeGenerator } from "../src/infrastructure/schemas/services/default-type-generator.service.js";
import { graphqlTypes } from "../src/infrastructure/schemas/services/graphql-types.service.js";
import { generateApiPaths } from "../src/infrastructure/schemas/services/openapi-paths.service.js";
import { fileWriter } from "./support/file-writer.js";
import { platformPath } from "./support/platform-path.js";
import { schemaSource } from "./support/schema-source.js";
const generate = (generator: DefaultTypeGenerator, input: TypeGenerationInput) =>
  Effect.runPromise(generator.generate(input).pipe(Effect.provide(platformServices())));

describe("client type generation", () => {
  it("generates GraphQL schema types using the validated SDL document", async () => {
    const root = join(process.cwd(), "apps/efkit/test/fixtures");
    const schema = await readFile(join(root, "graphql.graphql"), "utf8");
    const expected = await readFile(join(root, "generated/graphql.ts"), "utf8");
    expect(await graphqlTypes(schema)).toBe(expected);
    const directory = await mkdtemp(join(tmpdir(), "efkit-graphql-types-"));
    try {
      const output = join(directory, "graphql.ts");
      const generator = new DefaultTypeGenerator(schemaSource(), fileWriter(), platformPath());
      await generate(generator, {
        type: "graphql",
        schema: join(root, "graphql.graphql"),
        out: output,
        force: false,
      });

      expect(await readFile(output, "utf8")).toBe(expected);
      await expect(
        generate(generator, {
          type: "graphql",
          schema: join(root, "graphql.graphql"),
          out: output,
          force: false,
        }),
      ).rejects.toThrow("AlreadyExists");
      await expect(graphqlTypes("type Query {")).rejects.toThrow();
      await expect(graphqlTypes("type Broken { value: String }")).rejects.toThrow(
        "Query root type must be provided",
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it("generates TypeScript from emitted SDL and an HTTP schema source", async () => {
    const model = Schema.Struct({ name: Schema.String }).annotate({ identifier: "User" });
    @Query(model)
    @Payload(model)
    class GetUserResolver {
      handle(): never {
        throw new Error("Not executed");
      }
    }
    @Module()
    @UseGraphql({ adapter: yoga({}), handlers: [GetUserResolver] })
    class Root {}
    const directory = await mkdtemp(join(tmpdir(), "efkit-graphql-chain-"));
    @Module()
    @UseSchemaCli({ root: Root, out: directory })
    class CliRoot {}
    await Effect.runPromise(
      createApplication(CliRoot, { app: { logger: { level: "None" } } }).pipe(
        Effect.provideService(CliInvocation, {
          name: "test",
          version: "1.0.0",
          args: ["schema:generate", "--type=graphql"],
        }),
        Effect.provide(platformServices()),
      ),
    );
    const source = join(directory, "all/schema.graphql");
    const content = await readFile(source, "utf8");
    const server = createServer((request, response) => {
      response.writeHead(request.headers["x-test"] === "allowed" ? 200 : 401).end(content);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected TCP address");
    }
    try {
      const output = join(directory, "graphql.ts");
      const generator = new DefaultTypeGenerator(schemaSource(), fileWriter(), platformPath());
      await generate(generator, { type: "graphql", schema: source, out: output, force: false });
      const local = await readFile(output, "utf8");
      expect(local).toContain("export type User =");
      expect(local).toContain("export type UserInput =");
      expect(local).toContain("GetUser:");
      await generate(generator, {
        type: "graphql",
        schema: `http://127.0.0.1:${address.port}/schema`,
        header: "X-Test: allowed",
        out: output,
        force: true,
      });
      expect(await readFile(output, "utf8")).toBe(local);
      await expect(
        generate(generator, {
          type: "graphql",
          schema: `http://127.0.0.1:${address.port}/schema`,
          out: output,
          force: true,
        }),
      ).rejects.toThrow("HTTP 401");
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("generates identical OpenAPI paths from JSON and YAML", async () => {
    const root = join(process.cwd(), "apps/efkit/test/fixtures");
    const json = await readFile(join(root, "openapi.json"), "utf8");
    const expected = await readFile(join(root, "generated/paths.ts"), "utf8");
    expect(generateApiPaths(JSON.parse(json))).toBe(expected);
    const directory = await mkdtemp(join(tmpdir(), "efkit-types-"));
    try {
      const generator = new DefaultTypeGenerator(schemaSource(), fileWriter(), platformPath());
      const fromJson = join(directory, "from-json.ts");
      const fromYaml = join(directory, "from-yaml.ts");
      const inputs: TypeGenerationInput[] = [
        { type: "openapi", schema: join(root, "openapi.json"), out: fromJson, force: false },
        { type: "openapi", schema: join(root, "openapi.yaml"), out: fromYaml, force: false },
      ];
      for (const input of inputs) {
        await generate(generator, input);
      }
      const typescript = await readFile(fromYaml, "utf8");
      expect(await readFile(fromJson, "utf8")).toBe(expected);
      expect(typescript).toBe(expected);
      expect(typescript).toContain("export type Order =");
      expect(typescript).toContain('"200": Order');
      for (const input of inputs) {
        await expect(generate(generator, input)).rejects.toThrow("AlreadyExists");
      }
      expect(await readFile(fromJson, "utf8")).toBe(expected);
      expect(await readFile(fromYaml, "utf8")).toBe(expected);
      await expect(
        generate(generator, { type: "unknown", schema: "none", force: false }),
      ).rejects.toThrow("Unknown type");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("reports malformed OpenAPI YAML without echoing it and leaves the output untouched", async () => {
    const directory = await mkdtemp(join(tmpdir(), "efkit-types-"));
    const key = "SECRET-HEADER-VALUE";
    const text = "# Authorization: Bearer SECRET-DOCUMENT-VALUE\nopenapi: 3.1.0\npaths: [unclosed";
    await writeFile(join(directory, "openapi.yaml"), text);
    const server = createServer((request, response) => {
      response.writeHead(request.headers["x-api-key"] === key ? 200 : 401).end(text);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected TCP address");
    }
    const output = join(directory, "paths.ts");
    const local: TypeGenerationInput = {
      type: "openapi",
      schema: join(directory, "openapi.yaml"),
      out: output,
      force: false,
    };
    const remote: TypeGenerationInput = {
      type: "openapi",
      schema: `http://127.0.0.1:${address.port}/openapi.yaml`,
      header: `X-Api-Key: ${key}`,
      out: output,
      force: true,
    };
    try {
      const generator = new DefaultTypeGenerator(schemaSource(), fileWriter(), platformPath());
      const keep = "export const keep = true;\n";
      await writeFile(output, keep);
      for (const input of [local, remote]) {
        const error = (await generate(generator, input).catch((error: Error) => error)) as Error;
        const prefix = `${input.schema} is not valid openapi: `;
        expect(error.message.startsWith(prefix)).toBe(true);
        const reason = error.message.slice(prefix.length);
        expect(reason.length).toBeGreaterThan(0);
        for (const secret of [key, "SECRET-DOCUMENT-VALUE", "paths: [unclosed"]) {
          expect(error.message).not.toContain(secret);
          expect(String(error.cause)).not.toContain(secret);
        }
        expect(error.cause).toMatchObject({
          _tag: "EncodingError",
          kind: "Decode",
          module: "Yaml",
          message: reason,
        });
        expect(String(error.cause)).toBe(`EncodingError: ${reason}`);
        expect(await readFile(output, "utf8")).toBe(keep);
      }
      await rm(output);
      await expect(generate(generator, local)).rejects.toThrow("is not valid openapi");
      await expect(readFile(output)).rejects.toThrow("ENOENT");
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("generates payload interfaces and channel map from receive operations", async () => {
    const root = join(process.cwd(), "apps/efkit/test/fixtures");
    const json = await readFile(join(root, "asyncapi.json"), "utf8");
    const yaml = await readFile(join(root, "asyncapi.yaml"), "utf8");
    const output = await asyncApiTypes(json);
    expect(await asyncApiTypes(yaml)).toBe(output);
    expect(output).toBe(await readFile(join(root, "generated/channels.ts"), "utf8"));
    expect(output).toContain("export interface Channels");
    expect(output).toContain('"orders.created": OrderCreated;');
    expect(output).toContain('"orders.cancelled": OrderCancelled;');
    expect(output).toContain("'id': string");
    const duplicated = JSON.parse(json) as {
      channels: { cancelled: { messages: Record<string, unknown> } };
    };
    duplicated.channels.cancelled.messages["OrderCreated"] =
      duplicated.channels.cancelled.messages["OrderCancelled"];
    delete duplicated.channels.cancelled.messages["OrderCancelled"];
    const collision = await asyncApiTypes(JSON.stringify(duplicated));
    expect(collision).toContain('"orders.cancelled": OrderCreatedCancelled;');
    const withEnum = JSON.parse(json) as {
      channels: {
        created: {
          messages: {
            OrderCreated: { payload: { properties: Record<string, unknown> } };
          };
        };
      };
    };
    withEnum.channels.created.messages.OrderCreated.payload.properties["status"] = {
      type: "string",
      enum: ["new", "paid"],
    };
    withEnum.channels.created.messages.OrderCreated.payload.properties["order-id"] = {
      type: "string",
    };
    const enums = await asyncApiTypes(JSON.stringify(withEnum));
    expect(enums).toContain("'status'?: ReservedStatus;");
    expect(enums).toContain("'order-id'?: string;");
    expect(enums).toContain('export type ReservedStatus = "new" | "paid";');
  });

  it("generates the protobuf fixture file set using the project-local executable", async () => {
    const root = process.cwd();
    const directory = await mkdtemp(join(tmpdir(), "efkit-proto-test-"));
    try {
      const script = "node_modules/@grpc/proto-loader/build/bin/proto-loader-gen-types.js";
      await mkdir(join(directory, "node_modules/@grpc/proto-loader/build/bin"), {
        recursive: true,
      });
      await symlink(join(root, "apps/efkit", script), join(directory, script));
      process.chdir(directory);
      const generator = new DefaultTypeGenerator(schemaSource(), fileWriter(), platformPath());
      await generate(generator, {
        type: "protobuf",
        schema: join(root, "packages/extensions/client-grpc/test/greeter.proto"),
        force: false,
      });
      const files = async (directory: string, prefix = ""): Promise<string[]> => {
        const result: string[] = [];
        for (const entry of await readdir(directory, { withFileTypes: true })) {
          const path = join(prefix, entry.name);
          if (entry.isDirectory()) {
            result.push(...(await files(join(directory, entry.name), path)));
          } else {
            result.push(path);
          }
        }
        return result.sort();
      };
      expect(await files(join(directory, "src/generated/grpc"))).toEqual(
        await files(join(root, "packages/extensions/client-grpc/test/generated")),
      );
    } finally {
      process.chdir(root);
      await rm(directory, { recursive: true, force: true });
    }
  });
});
