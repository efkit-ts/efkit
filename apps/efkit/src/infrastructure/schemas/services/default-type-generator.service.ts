import type { Path, PlatformError } from "effect";
import { Effect, FileSystem, Result, Schema, Stream } from "effect";
import { Yaml } from "effect/encoding";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { TypeGenerationInput } from "../../../contracts/dtos/type-generation.dto.js";
import { FileWriter } from "../../../contracts/abstracts/file-writer.abstract.js";
import { SchemaSource } from "../../../contracts/abstracts/schema-source.abstract.js";
import { TypeGenerator } from "../../../contracts/abstracts/type-generator.abstract.js";
import { fromPromise } from "../../../lib/promise.lib.js";
import { ProtobufGenerationFailed } from "../errors/protobuf-generation-failed.errors.js";
import { asyncApiTypes } from "./asyncapi-types.service.js";
import { graphqlTypes } from "./graphql-types.service.js";
import { generateApiPaths } from "./openapi-paths.service.js";

const captureLimit = 1024 * 1024;

class TypeGenerationError extends Schema.TaggedError<TypeGenerationError>()("TypeGenerationError", {
  message: Schema.String,
}) {}

const capture = (
  source: Stream.Stream<Uint8Array, PlatformError.PlatformError>,
  stream: "stdout" | "stderr",
  schema: string,
): Effect.Effect<string, ProtobufGenerationFailed | PlatformError.PlatformError> =>
  Effect.suspend(() => {
    let size = 0;
    return source.pipe(
      Stream.mapEffect((chunk) =>
        Effect.suspend(() => {
          size += chunk.byteLength;
          return size > captureLimit
            ? Effect.fail(
                new ProtobufGenerationFailed({
                  schema,
                  reason: { _tag: "OutputLimit", stream },
                }),
              )
            : Effect.succeed(chunk);
        }),
      ),
      Stream.decodeText(),
      Stream.mkString,
    );
  });

const run = (command: ChildProcess.Command, schema: string) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const handle = yield* spawner.spawn(command);
    const { status, stderr } = yield* Effect.all(
      {
        status: handle.exitStatus,
        stdout: capture(handle.stdout, "stdout", schema),
        stderr: capture(handle.stderr, "stderr", schema),
      },
      { concurrency: "unbounded" },
    );
    if (status._tag === "Exited" && status.code === 0) {
      return;
    }
    return yield* Effect.fail(
      new ProtobufGenerationFailed({
        schema,
        reason:
          status._tag === "Exited"
            ? { _tag: "Exited", code: status.code, stderr }
            : { _tag: "Signaled", signal: status.signal, stderr },
      }),
    );
  });

const walk = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  directory: string,
): Effect.Effect<string[], PlatformError.PlatformError> =>
  Effect.flatMap(fs.readDirectoryEntries(directory), (entries) =>
    Effect.forEach(entries, (entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.type === "Directory") {
        return walk(fs, path, entryPath);
      }
      return Effect.succeed(entry.type === "File" ? [entryPath] : []);
    }).pipe(Effect.map((lists) => lists.flat())),
  );

const publish = (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  writer: FileWriter,
  input: TypeGenerationInput,
  output: string,
) =>
  Effect.gen(function* () {
    const target = path.resolve(input.out ?? "src/generated/grpc");
    const files = (yield* walk(fs, path, output)).map((file) => ({
      destination: path.join(target, path.relative(output, file)),
      path: file,
    }));
    for (const { destination } of files) {
      if (!input.force && (yield* fromPromise(() => writer.exists(destination)))) {
        return yield* Effect.fail(
          new TypeGenerationError({ message: `File already exists: ${destination}` }),
        );
      }
    }
    for (const { destination, path } of files) {
      const content = yield* fs.readFileString(path);
      yield* fromPromise(() => writer.create(destination, content, input.force));
    }
    if (!files.length) {
      return yield* Effect.fail(
        new TypeGenerationError({
          message: `No protobuf types generated from ${path.basename(input.schema)}`,
        }),
      );
    }
  });

/** The generator of a schema kind, and where its types go unless the call names a file. */
function generatorOf(type: string) {
  if (type === "openapi") {
    return {
      out: "src/generated/paths.ts",
      types: (text: string) => generateApiPaths(Result.getOrThrow(Yaml.parse(text))),
    };
  }
  return type === "graphql"
    ? { out: "src/generated/graphql.ts", types: graphqlTypes }
    : { out: "src/generated/channels.ts", types: asyncApiTypes };
}

export class DefaultTypeGenerator extends TypeGenerator {
  constructor(
    private readonly source: SchemaSource,
    private readonly writer: FileWriter,
    private readonly path: Path.Path,
  ) {
    super();
  }

  generate(input: TypeGenerationInput) {
    if (input.type === "protobuf") {
      return Effect.flatMap(
        fromPromise(() => this.source.read(input.schema, input.header)),
        (text) => this.protobuf(input, text),
      );
    }
    return fromPromise(() => this.write(input));
  }

  private async write(input: TypeGenerationInput) {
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
    const generator = generatorOf(input.type);
    const text = await this.source.read(input.schema, input.header);
    let output: string;
    try {
      output = await generator.types(text);
    } catch (cause) {
      throw new Error(
        `${input.schema} is not valid ${input.type}: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause },
      );
    }
    await this.writer.create(this.path.resolve(input.out ?? generator.out), output, input.force);
  }

  private protobuf(input: TypeGenerationInput, text: string) {
    return Effect.scoped(
      Effect.gen({ self: this }, function* () {
        const script = this.path.resolve(
          "node_modules/@grpc/proto-loader/build/bin/proto-loader-gen-types.js",
        );
        if (!(yield* fromPromise(() => this.writer.exists(script)))) {
          return yield* Effect.fail(
            new TypeGenerationError({ message: "install @grpc/proto-loader in the project" }),
          );
        }
        const fs = yield* FileSystem.FileSystem;
        const temp = yield* fs.makeTempDirectoryScoped({ prefix: "efkit-proto-" });
        const remote = /^https?:\/\//i.test(input.schema);
        const proto = remote
          ? this.path.join(temp, "download.proto")
          : this.path.resolve(input.schema);
        if (remote) {
          yield* fs.writeFileString(proto, text);
        }
        const output = this.path.join(temp, "output");
        yield* Effect.scoped(
          run(
            ChildProcess.make(
              process.execPath,
              [script, "--grpcLib=@grpc/grpc-js", "--outDir", output, proto],
              { detached: false },
            ),
            input.schema,
          ),
        );
        yield* publish(fs, this.path, this.writer, input, output);
      }),
    );
  }
}
