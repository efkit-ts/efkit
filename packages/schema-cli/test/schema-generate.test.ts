import type { ModuleClass } from "@effex/core/contracts";
import { NodeServices } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import { CliInvocation } from "@effex/cli";
import { Module, UseModule, createToken } from "@effex/core";
import { Effect } from "effect";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { UseSchemaCli } from "../src/index.js";
import { writeFiles } from "../src/lib/write-files.js";
import { generators } from "../src/services/generators.js";

function run(root: ModuleClass, args: readonly string[]) {
  return Effect.runPromise(
    createApplication(root, { config: { logger: { level: "None" } } }).pipe(
      Effect.provideService(CliInvocation, { name: "test-cli", version: "1.0.0", args }),
      Effect.provide(NodeServices.layer),
    ),
  );
}

describe("schema command", () => {
  it("writes documents in JSON and YAML, reports unchanged files and defers injected options", async () => {
    const out = await mkdtemp(join(tmpdir(), "effex-schema-cli-"));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const Input = createToken<string>("schema-test-input");
    let calls = 0;
    @Module()
    class Configured {
      static configure() {
        return {
          module: Configured,
          inject: [Input],
          factory: (value: string) => {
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
    const generator = {
      type: "openapi" as const,
      generate: () => [{ kind: "document" as const, path: "fake", document: { openapi: "3.1.0" } }],
    };
    generators.push(generator);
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
        "Unknown schema type",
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
      generators.splice(generators.indexOf(generator), 1);
      log.mockRestore();
      warn.mockRestore();
      await rm(out, { recursive: true, force: true });
    }
  });

  it("rejects duplicate and escaping output paths before writing", async () => {
    const out = await mkdtemp(join(tmpdir(), "effex-schema-write-"));
    try {
      const file = { kind: "text" as const, path: "same.proto", content: 'syntax = "proto3";' };
      await expect(writeFiles(out, [file, file], "json")).rejects.toThrow(
        "Duplicate generated file",
      );
      await expect(
        writeFiles(out, [{ ...file, path: "../outside.proto" }], "json"),
      ).rejects.toThrow("Invalid generated file path");
      expect(await writeFiles(out, [file], "yaml")).toEqual([expect.stringContaining("wrote")]);
      expect(await readFile(join(out, "same.proto"), "utf8")).toBe(file.content);
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});
