import type { ModuleClass } from "@efkit/core/contracts";
import { NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { Module, serviceKey, UseModule, createToken } from "@efkit/core";
import { Effect } from "effect";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { UseSchemaCli } from "../src/index.js";
import { writeFiles } from "../src/lib/write-files.js";
import { generators } from "../src/services/generators.js";

// `writeFiles` is an Effect over the platform's FileSystem and Path.
const write = (...args: Parameters<typeof writeFiles>) =>
  Effect.runPromise(Effect.provide(writeFiles(...args), NodeServices.layer));

function run(root: ModuleClass, args: readonly string[]) {
  return Effect.runPromise(
    createApplication(root, { app: { logger: { level: "None" } } }).pipe(
      Effect.provideService(CliInvocation, { name: "test-cli", version: "1.0.0", args }),
      Effect.provide(NodeServices.layer),
    ),
  );
}

describe("schema command", () => {
  it("writes documents in JSON and YAML, reports unchanged files and defers options that read a provider", async () => {
    const out = await mkdtemp(join(tmpdir(), "efkit-schema-cli-"));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const Input = createToken<string>("schema-test-input");
    let calls = 0;
    @Module()
    class Configured {
      static configure() {
        return {
          module: Configured,
          options: function* () {
            const value: string = yield* serviceKey(Input);
            calls++;
            return { value };
          },
        };
      }
    }
    @Module()
    @UseModule(Configured.configure())
    class Fixture {}
    @Module()
    @UseSchemaCli({ root: Fixture, out })
    class Cli {}
    const generator = async () => ({
      type: "openapi" as const,
      generate: () => [{ kind: "document" as const, path: "fake", document: { openapi: "3.1.0" } }],
    });
    const uninstalled = () =>
      Promise.reject(Object.assign(new Error("not installed"), { code: "ERR_MODULE_NOT_FOUND" }));
    // A type only a registered generator names: the command lists the registered types.
    const novel = async () => ({ type: "fake" as never, generate: () => [] });
    generators.push(generator, uninstalled, novel);
    try {
      const args = ["schema:generate", "--type=openapi", "--module=all"];
      await run(Cli, args);
      expect(JSON.parse(await readFile(join(out, "all/fake.json"), "utf8"))).toEqual({
        openapi: "3.1.0",
      });
      await run(Cli, args);
      expect(log).toHaveBeenCalledWith(expect.stringContaining("unchanged"));
      await run(Cli, [...args, "--format=yaml"]);
      expect(parse(await readFile(join(out, "all/fake.yaml"), "utf8"))).toEqual({
        openapi: "3.1.0",
      });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("injected options"));
      expect(calls).toBe(0);
      await expect(run(Cli, ["schema:generate", "--type=bad"])).rejects.toThrow(
        'Unknown schema type "bad"; supported: asyncapi, proto, graphql, openapi, openrpc, fake',
      );
      await expect(run(Cli, ["schema:generate", "--type=fake"])).rejects.toThrow(
        "declares nothing that can produce fake; it can generate: openapi",
      );
      await expect(run(Cli, ["schema:generate", "--type=openapi", "--format=bad"])).rejects.toThrow(
        "Unknown format",
      );
      await expect(run(Cli, ["schema:generate", "--type=proto"])).rejects.toThrow(
        "it can generate: openapi",
      );
      await expect(
        run(Cli, ["schema:generate", "--type=openapi", "--module=missing"]),
      ).rejects.toThrow("Unknown module");
    } finally {
      generators.splice(generators.indexOf(generator), 3);
      log.mockRestore();
      warn.mockRestore();
      await rm(out, { recursive: true, force: true });
    }
  });

  it("rejects a path that resolves to the output root or an absolute path", async () => {
    const out = await mkdtemp(join(tmpdir(), "efkit-schema-root-"));
    try {
      // Each of these resolves to `out` itself; resolveWithin accepts them, so they are guarded.
      for (const path of ["", ".", "a/..", "./"]) {
        await expect(write(out, [{ kind: "text", path, content: "x" }], "json")).rejects.toThrow(
          "Invalid generated file path",
        );
      }
      await expect(
        write(out, [{ kind: "text", path: join(out, "elsewhere.json"), content: "x" }], "json"),
      ).rejects.toThrow("Invalid generated file path");
      expect(await readdir(out)).toEqual([]);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  it("rejects duplicate and escaping output paths before writing", async () => {
    const out = await mkdtemp(join(tmpdir(), "efkit-schema-write-"));
    try {
      const file = { kind: "text" as const, path: "same.proto", content: 'syntax = "proto3";' };
      await expect(write(out, [file, file], "json")).rejects.toThrow("Duplicate generated file");
      await expect(write(out, [{ ...file, path: "../outside.proto" }], "json")).rejects.toThrow(
        "Invalid generated file path",
      );
      expect(await write(out, [file], "yaml")).toEqual([expect.stringContaining("wrote")]);
      expect(await readFile(join(out, "same.proto"), "utf8")).toBe(file.content);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  it("round-trips YAML-ambiguous strings, scalar and collection types and refs, then reports unchanged", async () => {
    const literals = [
      "on",
      "no",
      "null",
      "true",
      "123",
      "1.5",
      "~",
      "*a",
      "#c",
      "",
      "yes",
      "y",
      "n",
      "off",
      "1_000",
      "0X1F",
      "2024-01-01",
      "---x",
    ];
    const document = {
      $ref: "#/components/schemas/User",
      literals,
      keys: Object.fromEntries([...literals, "<<"].map((literal) => [literal, literal])),
      scalars: {
        string: "text",
        integer: 42,
        negative: -1,
        float: 1.5,
        exponent: 1e21,
        enabled: true,
        disabled: false,
        nil: null,
      },
      collections: {
        empty: {},
        list: [],
        nested: [[1, "two"], { three: [4] }],
        multiline: "first line\nsecond line\n",
        long: "x".repeat(200),
      },
    };
    const out = await mkdtemp(join(tmpdir(), "efkit-schema-yaml-"));
    const file = { kind: "document" as const, path: "round-trip", document };
    try {
      expect(await write(out, [file], "yaml")).toEqual([expect.stringContaining("wrote")]);
      const yaml = await readFile(join(out, "round-trip.yaml"), "utf8");
      const lines = yaml.split("\n").map((line) => line.trim());
      for (const literal of literals) {
        expect(lines).toContain(`- ${JSON.stringify(literal)}`);
        expect(lines).toContain(`${JSON.stringify(literal)}: ${JSON.stringify(literal)}`);
      }
      expect(lines).toContain('"<<": <<');
      expect(parse(yaml)).toEqual(document);
      expect(await write(out, [file], "yaml")).toEqual([expect.stringContaining("unchanged")]);
      expect(await readFile(join(out, "round-trip.yaml"), "utf8")).toBe(yaml);
      await write(out, [file], "json");
      expect(JSON.parse(await readFile(join(out, "round-trip.json"), "utf8"))).toEqual(document);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  it("rewrites a YAML file written in the previous layout once without changing its document", async () => {
    const out = await mkdtemp(join(tmpdir(), "efkit-schema-yaml-"));
    const file = {
      kind: "document" as const,
      path: "layout",
      document: { asyncapi: "3.0.0", channel: "on", keys: { yes: "no" } },
    };
    try {
      await writeFile(join(out, "layout.yaml"), "asyncapi: 3.0.0\nchannel: on\nkeys:\n  yes: no\n");
      expect(await write(out, [file], "yaml")).toEqual([expect.stringContaining("wrote")]);
      expect(parse(await readFile(join(out, "layout.yaml"), "utf8"))).toEqual(file.document);
      expect(await write(out, [file], "yaml")).toEqual([expect.stringContaining("unchanged")]);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });

  const circular: Record<string, unknown> = {};
  circular.self = circular;
  it.each([
    ["a bigint", { id: 1n }, "Cannot print a bigint at value.id"],
    ["a function", { id: () => 1 }, "Cannot print a function at value.id"],
    ["a circular reference", circular, "Circular reference at value.self"],
  ] as const)(
    "rejects %s with the output path and cause before writing any file",
    async (_, document, message) => {
      const out = await mkdtemp(join(tmpdir(), "efkit-schema-yaml-"));
      // Printable files come first, so writing before planning would leave them behind.
      const files = [
        {
          kind: "text" as const,
          path: "batch/schema.graphql",
          content: "type Query { hello: String }",
        },
        { kind: "document" as const, path: "batch/good", document: { ok: true } },
        { kind: "document" as const, path: "batch/bad", document },
      ];
      try {
        const error = await write(out, files, "yaml").then(
          () => undefined,
          (error: Error) => error,
        );
        expect(error?.message).toContain(join(out, "batch/bad.yaml"));
        expect(error?.message).toContain(message);
        expect(error?.cause).toMatchObject({
          _tag: "EncodingError",
          kind: "Encode",
          module: "Yaml",
          message,
        });
        expect(await readdir(out)).toEqual([]);
      } finally {
        await rm(out, { recursive: true, force: true });
      }
    },
  );
});
