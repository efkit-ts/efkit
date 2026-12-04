# Plan 07: approved data codecs

**Status: plan.** Proposed work for [ROADMAP](../ROADMAP.md) item 07.
Orchestrator: [foundation 00–07](./foundation-00-07.md). No dependency on
other items.

## Every task ends the same way

Details: [per-task procedure](./foundation-00-07.md#per-task-procedure).

1. Targeted tests while iterating.
   Add every unstable Effect API that typecheck names to `allowedUnstableApis`
   in the root [tsconfig.json](../../tsconfig.json), keeping the list sorted.
2. Docs edits listed per task.
3. ROADMAP: set the item 07 status paragraph to the task's **Status line**
   ([rules](./foundation-00-07.md#updating-the-roadmap)).
4. Adoption: `node .agents/skills/effect-api-table/scripts/refresh.mjs`, add
   the task's note, then `refresh.mjs --check`
   ([rules](./foundation-00-07.md#updating-the-adoption-tracker)).
5. After all edits, the [gate](./foundation-00-07.md#per-task-procedure):
   `pnpm exec oxfmt <changed files>`, `pnpm check`, `pnpm docs:check`,
   `refresh.mjs --check`. Then `git add <this task's files>`, then `git commit` with the task's message and
   `Roadmap 07.x.` in the body. `git status --short` must be empty.

No task here touches dispatch or DI, so there is no benchmark gate.

## Background

- Effect 4.2.0 ships the codecs under `effect/encoding`. The repository
  already imports `Yaml` that way
  (`import { Yaml } from "effect/encoding"` in
  [write-files.ts](../../packages/schema-cli/src/lib/write-files.ts)), so use
  `import { Csv, JsonArray, Ndjson } from "effect/encoding"`.
- `Csv.decodeSchema(schema)(options?, parseOptions?)` returns a `Channel`
  from byte chunks to non-empty chunks of decoded rows. `options` is
  `{ delimiter?, maxRecordSize?, ignoreEmptyLines?, headers?, disableCodecs? }`.
  `headers: true` maps the header row to struct fields. Failures are
  `Csv.CsvError` (`kind: "Syntax" | "RecordSize" | "Header"`, with record and
  line) and `Schema.SchemaError`. `Csv.encodeSchema(schema)(options?)` encodes
  with `{ delimiter?, newline?, columns?, headers? }`. Read
  `node_modules/effect/src/encoding/Csv.ts` around the `decodeSchema` and
  `encodeSchema` definitions before writing code.
- `Ndjson.decodeSchema(schema)({ maxLineBytes?, ignoreEmptyLines? })` and
  `JsonArray.decodeSchema(schema)({ pointer?, maxDepth?, maxElementSize? })`
  have the same shape, with `NdjsonError`/`JsonArrayError`. Both have
  `encodeSchema(schema)()`.
- `HttpServerResponse.stream(body: Stream<Uint8Array, E>, { contentType?, status?, headers? })`
  streams a response (`effect/http`).
- [MultipartUploads](../../packages/http/src/services/multipart-uploads.ts) is
  the precedent: a handler-side service registered with `@UseLayer`, read with
  `yield* serviceKey(MultipartUploads)`, with a tagged error
  ([upload-rejected.ts](../../packages/http/src/errors/upload-rejected.ts)).
  Its tests build requests with
  `HttpServerRequest.fromWeb(new Request(...))` and chunk bodies with a
  `ReadableStream`
  ([upload.test.ts](../../packages/http/test/upload.test.ts)).
- A request's raw body stream is `request.stream`. Content types are parsed in
  [read-body.ts](../../packages/http/src/payload/read-body.ts): before `;`,
  trimmed, lowercased.

**Design.** Record import is a handler-side `@efkit/http` service, not a
`@Payload` body parser, because rows must be read incrementally and never
buffered. A source is either an `HttpServerRequest` (content type checked,
body streamed) or any `Stream<Uint8Array>`, such as a multipart file part's
content or a file read. Decode errors keep their identity: `CsvError`,
`NdjsonError`, `JsonArrayError`, `Schema.SchemaError`. `RecordImportRejected`
is only for a wrong content type. Every format defaults its per-record size
limit to `1024 * 1024`. The unit differs by codec: CSV `maxRecordSize` and
JSON-array `maxElementSize` count UTF-16 code units of decoded text, NDJSON
`maxLineBytes` counts UTF-8 bytes. Name the units in option docs and README.

**Scope.** `Csv`, `Ndjson` and `JsonArray` are adopted here. `Xml`, `Tar`,
`Zip`, `Ini`, `Json5`, `Jsonc`, `Toml`, `Base64`, `Base64Url`, `Hex`,
`EncodingError` and `SchemaBinary` stay approved. The roadmap adopts them "in
the tools or features that need them", and no task in this plan needs them.

## 07.1 Typed CSV import

**Goal.** `RecordImports.csv(source, schema, options?)` turns a CSV request
body or byte stream into a `Stream` of schema-typed rows, one row at a time.

**Steps.**

1. `packages/http/src/errors/record-import-rejected.ts`:

   ```ts
   import { Schema } from "effect";

   export class RecordImportRejected extends Schema.TaggedError<RecordImportRejected>()(
     "RecordImportRejected",
     { message: Schema.String },
   ) {}
   ```

   Export it from [index.ts](../../packages/http/src/index.ts), unlike
   `UploadRejected`, because callers need to match it.

2. `packages/http/src/types/record-import.ts` (types only):

   ```ts
   export type RecordSource<E = never> =
     | HttpServerRequest.HttpServerRequest
     | Stream.Stream<Uint8Array, E>;

   export interface CsvImportOptions {
     readonly headers?: boolean;
     readonly delimiter?: string;
     readonly maxRecordSize?: number;
     readonly ignoreEmptyLines?: boolean;
   }
   ```

   Export both types from the package index.

3. `packages/http/src/upload/record-bytes.ts`:

   ```ts
   export function recordBytes<E>(
     source: RecordSource<E>,
     contentTypes: readonly string[],
   ): Stream.Stream<Uint8Array, E | RecordImportRejected | /* request body error type */ unknown> {
     if (!HttpServerRequest.isHttpServerRequest(source)) {
       return source;
     }
     const actual = source.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
     return actual !== undefined && contentTypes.includes(actual)
       ? source.stream
       : Stream.fail(
           new RecordImportRejected({ message: `Expected ${contentTypes.join(" or ")} body` }),
         );
   }
   ```

   Use the real request guard and body error type from
   `node_modules/effect/src/http/HttpServerRequest.ts`. If there is no
   `isHttpServerRequest`, test `Stream.isStream(source)` first. Replace
   `unknown` with the precise error type.

4. `packages/http/src/services/record-imports.ts`:

   ```ts
   const defaultRecordSize = 1_048_576;

   export class RecordImports {
     csv<S extends Schema.Constraint, E = never>(
       source: RecordSource<E>,
       schema: S,
       options: CsvImportOptions = {},
     ) {
       return recordBytes(source, ["text/csv"]).pipe(
         Stream.pipeThroughChannel(
           Csv.decodeSchema(schema)({
             headers: options.headers ?? true,
             maxRecordSize: options.maxRecordSize ?? defaultRecordSize,
             ...(options.delimiter === undefined ? {} : { delimiter: options.delimiter }),
             ...(options.ignoreEmptyLines === undefined
               ? {}
               : { ignoreEmptyLines: options.ignoreEmptyLines }),
           }),
         ),
       );
     }
   }
   ```

   Read `Stream.pipeThroughChannel` (and `pipeThroughChannelOrFail`) in
   `node_modules/effect/src/Stream.ts`, and check how `Csv.decode`'s channel
   expects its input: single `Uint8Array` elements or non-empty chunks. Adapt
   so that the result is `Stream<S["Type"], …>` with one element per row, and
   the upstream error type is preserved. The Csv doc examples near
   `decodeSchemaString` show a working pipeline. Copy that shape.

5. Export `RecordImports` from [index.ts](../../packages/http/src/index.ts),
   next to `MultipartUploads`.

**Tests.** New `packages/http/test/record-imports.test.ts`. Schema:
`const Person = Schema.Struct({ name: Schema.String, age: Schema.NumberFromString })`.
Use `Stream.runCollect` and convert with `Array.from`.

1. Body `"name,age\nAda,36\nGrace,45\nLinus,28\n"` with
   `content-type: text/csv` decodes to three rows. `age` is a `number`.
2. The same body delivered in 3-byte chunks (copy the chunking
   `ReadableStream` from upload.test.ts) decodes to the same rows.
3. Incremental: a `ReadableStream` that enqueues `"name,age\nAda,36\n"` and
   never closes. `Stream.runHead` of the import returns `Ada`; the test
   finishes without the body ending.
4. `content-type: application/json` fails with `RecordImportRejected`
   (`_tag` and `message`). `text/csv; charset=utf-8` is accepted.
5. `age: "old"` fails with a `SchemaError` (`_tag: "SchemaError"`). A record
   longer than `maxRecordSize: 16` fails with a `CsvError` of
   `kind: "RecordSize"`. A record of ten `€` characters (10 code units, 30 UTF-8 bytes)
   passes `maxRecordSize: 16`, proving the limit counts code units, not bytes.
6. A plain `Stream.make(new TextEncoder().encode("name,age\nAda,36\n"))`
   source decodes without any content-type check.
7. `{ headers: false }` with a tuple schema
   `Schema.Tuple([Schema.String, Schema.NumberFromString])` decodes
   header-less rows. Check that the Csv module supports tuple schemas for
   array records; if not, drop this case and note it in the commit.

**Command.** `pnpm vitest run packages/http/test/record-imports.test.ts`.

**Docs.** [packages/http/README.md](../../packages/http/README.md): add
`## Record imports` after `## Multipart uploads`. Include a handler example:

```ts
@Post("/people/import")
class ImportPeople {
  *handle(context: HttpEventContext) {
    const imports = yield* serviceKey(RecordImports);
    const count = yield* Stream.runCount(imports.csv(context.request, Person));
    return { imported: count };
  }
}

@Module()
@UseLayer(RecordImports)
@UseHttp({ handlers: [ImportPeople] })
class PeopleModule {}
```

Also cover the accepted content type, the `1024 * 1024` record default and
its unit per format, the error
types and how to `Stream.catchTag` them, and a multipart file part as a
source. Check the handler-context type name used elsewhere in that README.

**Status line.** `**Status.** Done: 07.1. Next: 07.2. Plan: [07](./plans/07-data-codecs.md).`
In item 07's **Effect adoption.** paragraph, add "`Csv` is in use for HTTP
record import."

**Adoption.** Refresh, so `effect/encoding/Csv` becomes `in use`. Add under
**In use**:

> **Record import:** `RecordImports` in `@efkit/http` decodes request bodies
> or byte streams row by row with `Csv.decodeSchema`.

**Commit.** `feat(http): add typed incremental CSV import`

## 07.2 NDJSON and JSON-array import

**Goal.** `RecordImports.ndjson` and `RecordImports.jsonArray`, the same way.

**Steps.**

1. Types in `types/record-import.ts`:

   ```ts
   export interface NdjsonImportOptions {
     readonly maxLineBytes?: number;
     readonly ignoreEmptyLines?: boolean;
   }
   export interface JsonArrayImportOptions {
     readonly pointer?: string;
     readonly maxDepth?: number;
     readonly maxElementSize?: number;
   }
   ```

   Export them.

2. In `RecordImports`:
   - `ndjson(source, schema, options: NdjsonImportOptions = {})` with content
     types `["application/x-ndjson", "application/jsonl"]` and
     `Ndjson.decodeSchema(schema)({ maxLineBytes: options.maxLineBytes ?? defaultRecordSize, ...ignoreEmptyLines })`.
   - `jsonArray(source, schema, options: JsonArrayImportOptions = {})` with
     content type `["application/json"]` and
     `JsonArray.decodeSchema(schema)({ maxElementSize: options.maxElementSize ?? defaultRecordSize, ...pointer, ...maxDepth })`.
   - Reuse the 07.1 pipeline helper. If `csv`, `ndjson` and `jsonArray` would
     repeat the pipe, extract one private function in the same file.

**Tests.** Add to `record-imports.test.ts`, with the same `Person` schema and
`age` as a number in JSON (`Schema.Number`):

1. For each format: three rows decode; 3-byte chunks give the same rows; a
   never-closing body yields its first row through `Stream.runHead`; a wrong
   content type fails with `RecordImportRejected`; a bad row fails with
   `SchemaError`; an oversized record fails with the format's error
   (`NdjsonError` or `JsonArrayError`).
2. `jsonArray` with `pointer: "/items"` reads `{ "items": [ ... ] }`.
3. `ndjson` skips empty lines when `ignoreEmptyLines: true`.
4. Units: with `maxLineBytes: 16`, an NDJSON line whose JSON text is 6 `€`
   characters inside a string (more than 16 UTF-8 bytes, fewer than 16 code
   units) fails with `NdjsonError`.

**Command.** `pnpm vitest run packages/http/test/record-imports.test.ts`.

**Docs.** http README `## Record imports`: the two formats, their content
types and options.

**Status line.** `**Status.** Done: 07.1, 07.2. Next: 07.3. Plan: [07](./plans/07-data-codecs.md).`
In item 07's **Effect adoption.** paragraph, add that `Ndjson` and `JsonArray`
are in use.

**Adoption.** Refresh, so `effect/encoding/Ndjson` and `effect/encoding/JsonArray`
become `in use`. Extend the 07.1 note: "…with `Csv.decodeSchema`,
`Ndjson.decodeSchema` and `JsonArray.decodeSchema`."

**Commit.** `feat(http): add NDJSON and JSON-array record import`

## 07.3 Streamed record export responses

**Goal.** `RecordExports` streams schema-encoded rows as CSV, NDJSON or a JSON
array response.

**Steps.**

1. `packages/http/src/types/record-export.ts`:
   `export interface CsvExportOptions { readonly headers?: boolean; readonly columns?: readonly string[]; readonly delimiter?: string; }`.
2. `packages/http/src/services/record-exports.ts`:

   ```ts
   export class RecordExports {
     csv<S extends Schema.Constraint, E>(
       rows: Stream.Stream<S["Type"], E>,
       schema: S,
       options: CsvExportOptions = {},
     ) {
       return HttpServerResponse.stream(
         rows.pipe(
           Stream.pipeThroughChannel(
             Csv.encodeSchema(schema)({ headers: options.headers ?? true, ...rest }),
           ),
         ),
         { contentType: "text/csv; charset=utf-8" },
       );
     }
     ndjson(rows, schema) {
       /* Ndjson.encodeSchema(schema)(), "application/x-ndjson" */
     }
     jsonArray(rows, schema) {
       /* JsonArray.encodeSchema(schema)(), "application/json" */
     }
   }
   ```

   Adapt the generic constraints to what `encodeSchema` requires (it may need
   the schema's encoding services to be `never`). Match the channel input
   shape as in 07.1. Encoding failures stay in the response body stream. Say
   so in the docs.

3. Export `RecordExports` and `CsvExportOptions` from the package index.

**Tests.** New `packages/http/test/record-exports.test.ts`. For each format,
build the response from
`Stream.make({ name: "Ada", age: 36 }, { name: "Smith, Jo", age: 45 })`, read
it with `HttpServerResponse.toWeb(response)` and `await web.text()` (check the
function name in `effect/http`), and compare:

1. CSV: `"name,age\r\nAda,36\r\n\"Smith, Jo\",45\r\n"` (check the default
   newline; use `newline: "\n"` if you add that option). Content type
   `text/csv; charset=utf-8`.
2. NDJSON: two JSON lines, each ending in `\n`, with content type
   `application/x-ndjson`.
3. JSON array: `JSON.parse` of the body equals the two rows. Content type is
   `application/json`.
4. `columns: ["age", "name"]` reorders the CSV columns.

**Command.** `pnpm vitest run packages/http/test/record-exports.test.ts`.

**Docs.** http README: add `## Record exports` after `## Record imports`, with
an example handler returning `exports.csv(rows, Person)` and
`@UseLayer(RecordExports)`.

**Status line.** `**Status.** Done: 07.1–07.3. Next: 07.4. Plan: [07](./plans/07-data-codecs.md).`

**Adoption.** Refresh (no new module). Extend the note: "`RecordExports`
streams responses with the same modules' `encodeSchema`."

**Commit.** `feat(http): add streamed CSV, NDJSON and JSON-array responses`

## 07.4 Import/export example routes

**Goal.** A runnable example of both services.

**Steps.**

1. In [apps/example-uws](../../apps/example-uws/README.md), add a `people`
   feature module following [apps/AGENTS.md](../../apps/AGENTS.md) and the
   existing `greeting` module layout (`ls -R apps/example-uws/src/modules/greeting`):
   - `presentation/models/person.models.ts`: the `Person` schema
     (`name: Schema.String`, `age: Schema.NumberFromString` for import) and
     the `PersonRow` export schema, next to the handlers that use them, like
     `greeting/presentation/models/greeting-body.models.ts`. Not in
     `contracts/` (non-executable) or `domain/` (no external dependencies).
   - `presentation/handlers/import-people.handlers.ts`: `@Post("/people/import")`,
     returning `{ imported: number }` from `Stream.runCount(imports.csv(context.request, Person))`.
   - `presentation/handlers/export-people.handlers.ts`: `@Get("/people/export")`,
     returning `exports.csv(Stream.fromIterable(samplePeople), PersonRow)` for a
     fixed two-person list.
   - `people.module.ts`: `@Module()`, `@UseLayer(RecordImports)`,
     `@UseLayer(RecordExports)`, `@UseHttp({ handlers: [ImportPeople, ExportPeople] })`.
2. Compose `PeopleModule` in `apps/example-uws/src/app.ts` with `@UseModule`.

**Tests.** Add cases to
[http-routes.test.ts](../../apps/example-uws/test/http-routes.test.ts) with
its existing request helper:

1. `POST /people/import` with a 3-row CSV (`content-type: text/csv`) answers
   2xx with `{ imported: 3 }`.
2. `GET /people/export` answers with `text/csv` content and the expected text.
3. `POST /people/import` with `content-type: application/json` does not
   answer 2xx.

**Command.** `pnpm vitest run apps/example-uws`.

**Docs.** [apps/example-uws/README.md](../../apps/example-uws/README.md): the
two routes with `curl` examples:

```sh
curl -X POST http://localhost:3000/people/import -H 'content-type: text/csv' --data-binary $'name,age\nAda,36\n'
curl http://localhost:3000/people/export
```

Check the port the example uses.

**Status line.** `**Status.** Done. Plan: [07](./plans/07-data-codecs.md).`
Change the mermaid node to `n07["07 Approved data codecs (done)"]`.

**Adoption.** Verify only. The example uses the `Csv` APIs already recorded
in 07.1–07.3. Run `refresh.mjs --check` and write
`adoption: refreshed, no decision change` in the commit body.

**Commit.** `feat(example-uws): add CSV import and export routes`
