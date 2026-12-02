import { generateApiPaths } from "@effex/client-fetch";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { parse } from "yaml";
import type { TypeGenerationInput } from "../../../contracts/dtos/type-generation.dto.js";
import { FileWriter } from "../../../contracts/abstracts/file-writer.abstract.js";
import { SchemaSource } from "../../../contracts/abstracts/schema-source.abstract.js";
import { TypeGenerator } from "../../../contracts/abstracts/type-generator.abstract.js";
import { asyncApiTypes } from "./asyncapi-types.service.js";
import { graphqlTypes } from "./graphql-types.service.js";

const exec = promisify(execFile);

export class DefaultTypeGenerator extends TypeGenerator {
  constructor(
    private readonly source: SchemaSource,
    private readonly writer: FileWriter,
  ) {
    super();
  }

  async generate(input: TypeGenerationInput) {
    if (
      input.type !== "openapi" &&
      input.type !== "protobuf" &&
      input.type !== "asyncapi" &&
      input.type !== "graphql"
    ) {
      throw new Error(
        `Unknown type "${input.type}"; supported: openapi, protobuf, asyncapi, graphql`,
      );
    }
    const text = await this.source.read(input.schema, input.header);
    if (input.type === "protobuf") {
      await this.protobuf(input, text);
      return;
    }
    let output: string;
    try {
      output =
        input.type === "openapi"
          ? generateApiPaths(parse(text))
          : input.type === "graphql"
            ? await graphqlTypes(text)
            : await asyncApiTypes(text);
    } catch (cause) {
      throw new Error(
        `${input.schema} is not valid ${input.type}: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause },
      );
    }
    const out =
      input.out ??
      (input.type === "openapi"
        ? "src/generated/paths.ts"
        : input.type === "graphql"
          ? "src/generated/graphql.ts"
          : "src/generated/channels.ts");
    await this.writer.create(resolve(out), output, input.force);
  }

  private async protobuf(input: TypeGenerationInput, text: string) {
    const binary = resolve("node_modules/.bin/proto-loader-gen-types");
    if (!(await this.writer.exists(binary))) {
      throw new Error("install @grpc/proto-loader in the project");
    }
    const temp = await mkdtemp(join(tmpdir(), "effex-proto-"));
    try {
      const remote = /^https?:\/\//i.test(input.schema);
      const proto = remote ? join(temp, "download.proto") : resolve(input.schema);
      if (remote) {
        await writeFile(proto, text);
      }
      const output = join(temp, "output");
      try {
        await exec(binary, ["--grpcLib=@grpc/grpc-js", "--outDir", output, proto], {
          cwd: process.cwd(),
        });
      } catch (cause) {
        const detail =
          cause instanceof Error && "stderr" in cause && typeof cause.stderr === "string"
            ? cause.stderr
            : String(cause);
        throw new Error(`${input.schema} is not valid protobuf: ${detail}`, { cause });
      }
      const generated: string[] = [];
      const visit = async (directory: string): Promise<void> => {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
          const path = join(directory, entry.name);
          if (entry.isDirectory()) {
            await visit(path);
          } else if (entry.isFile()) {
            generated.push(path);
          }
        }
      };
      await visit(output);
      const target = resolve(input.out ?? "src/generated/grpc");
      for (const path of generated) {
        const destination = join(target, relative(output, path));
        if (!input.force && (await this.writer.exists(destination))) {
          throw new Error(`File already exists: ${destination}`);
        }
      }
      for (const path of generated) {
        await this.writer.create(
          join(target, relative(output, path)),
          await readFile(path, "utf8"),
          input.force,
        );
      }
      if (!generated.length) {
        throw new Error(`No protobuf types generated from ${basename(input.schema)}`);
      }
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
}
