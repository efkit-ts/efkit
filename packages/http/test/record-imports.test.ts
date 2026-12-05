import { Cause, Effect, Exit, Option, Schema, Stream } from "effect";
import { HttpServerRequest } from "effect/http";
import { describe, expect, it } from "vitest";
import type { JsonArrayImportOptions, NdjsonImportOptions, RecordSource } from "../src/index.js";
import { RecordImportRejected, RecordImports } from "../src/index.js";

// A CSV cell is a string. FiniteFromString rejects text such as "old";
// NumberFromString uses JavaScript coercion and would decode it as NaN.
const Person = Schema.Struct({ name: Schema.String, age: Schema.FiniteFromString });
const encoder = new TextEncoder();
const imports = new RecordImports();

function request(body: BodyInit, contentType: string): HttpServerRequest.HttpServerRequest {
  const options: RequestInit & { duplex: "half" } = {
    method: "POST",
    body,
    duplex: "half",
    headers: { "content-type": contentType },
  };
  return HttpServerRequest.fromWeb(new Request("http://localhost/import", options));
}

function chunked(text: string, chunkSize: number): ReadableStream<Uint8Array> {
  const bytes = encoder.encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        controller.enqueue(bytes.subarray(offset, offset + chunkSize));
      }
      controller.close();
    },
  });
}

function openBody(text: string): ReadableStream<Uint8Array> {
  const bytes = encoder.encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
    },
  });
}

function rows<A, E>(stream: Stream.Stream<A, E>): Promise<Array<A>> {
  return Effect.runPromise(Stream.runCollect(stream)).then((chunk) => Array.from(chunk));
}

async function failure<A, E>(stream: Stream.Stream<A, E>): Promise<unknown> {
  const exit = await Effect.runPromise(Effect.exit(Stream.runCollect(stream)));
  return Exit.isSuccess(exit) ? undefined : Cause.squash(exit.cause);
}

const csv = "name,age\nAda,36\nGrace,45\nLinus,28\n";
const people = [
  { name: "Ada", age: 36 },
  { name: "Grace", age: 45 },
  { name: "Linus", age: 28 },
];

describe("CSV record import", () => {
  it("decodes rows from a CSV request body", async () => {
    const decoded = await rows(imports.csv(request(csv, "text/csv"), Person));
    expect(decoded).toEqual(people);
    expect(typeof decoded[0]?.age).toBe("number");
  });

  it("decodes rows split across byte chunks", async () => {
    expect(await rows(imports.csv(request(chunked(csv, 3), "text/csv"), Person))).toEqual(people);
  });

  it("yields the first row before the body ends", async () => {
    const import_ = imports.csv(request(openBody(csv), "text/csv"), Person);
    const head = await Effect.runPromise(import_.pipe(Stream.runHead));
    expect(Option.getOrThrow(head)).toEqual(people[0]);
  });

  it("rejects any media type other than text/csv", async () => {
    const rejected = await failure(imports.csv(request(csv, "application/json"), Person));
    expect(rejected).toBeInstanceOf(RecordImportRejected);
    expect(rejected).toMatchObject({
      _tag: "RecordImportRejected",
      message: "Expected text/csv body",
    });
    expect(await rows(imports.csv(request(csv, "text/csv; charset=utf-8"), Person))).toEqual(
      people,
    );
  });

  it("keeps schema and record size failures", async () => {
    const invalid = "name,age\nAda,old\n";
    expect(await failure(imports.csv(request(invalid, "text/csv"), Person))).toMatchObject({
      _tag: "SchemaError",
    });
    const oversized = "name,age\nA very long name,36\n";
    const error = await failure(
      imports.csv(request(oversized, "text/csv"), Person, { maxRecordSize: 16 }),
    );
    expect(error).toMatchObject({ _tag: "CsvError", kind: "RecordSize" });
    // maxRecordSize counts UTF-16 code units: ten "€" are 10 units but 30 bytes.
    const euros = `name,age\n${"€".repeat(10)},36\n`;
    expect(
      await rows(imports.csv(request(euros, "text/csv"), Person, { maxRecordSize: 16 })),
    ).toEqual([{ name: "€€€€€€€€€€", age: 36 }]);
  });

  it("reads a byte stream without a media-type check", async () => {
    expect(await rows(imports.csv(Stream.make(encoder.encode(csv)), Person))).toEqual(people);
  });

  it("reads a multipart file part as a byte stream", async () => {
    const form = new FormData();
    form.append("file", new Blob([csv]), "people.csv");
    const encoded = new Request("http://localhost/import", { method: "POST", body: form });
    const incoming = HttpServerRequest.fromWeb(
      new Request("http://localhost/import", {
        method: "POST",
        body: await encoded.arrayBuffer(),
        headers: { "content-type": encoded.headers.get("content-type")! },
      }),
    );
    const imported = incoming.multipartStream.pipe(
      Stream.filter((part) => part._tag === "File"),
      Stream.flatMap((file) => imports.csv(file.content, Person)),
    );
    expect(await rows(imported)).toEqual(people);
  });

  it("decodes headerless rows with a tuple schema", async () => {
    const cells = Schema.Tuple([Schema.String, Schema.Number]);
    const decoded = await rows(
      imports.csv(request("Ada,36\nGrace,45\n", "text/csv"), cells, { headers: false }),
    );
    expect(decoded).toEqual([
      ["Ada", 36],
      ["Grace", 45],
    ]);
  });

  it("preserves the error of a failing byte stream", async () => {
    const error = new Error("upstream failed");
    expect(await failure(imports.csv(Stream.fail(error), Person))).toBe(error);
  });
});

// JSON carries real numbers, so these formats take Schema.Number for age.
const JsonPerson = Schema.Struct({ name: Schema.String, age: Schema.Number });
type JsonPersonType = (typeof JsonPerson)["Type"];

function importNdjson(source: RecordSource, options: NdjsonImportOptions = {}) {
  return imports.ndjson(source, JsonPerson, options);
}

function importJsonArray(source: RecordSource, options: JsonArrayImportOptions = {}) {
  return imports.jsonArray(source, JsonPerson, options);
}

interface RecordFormat {
  readonly name: string;
  readonly contentType: string;
  readonly expected: string;
  readonly text: string;
  readonly firstRecord: string;
  readonly badRecord: string;
  readonly oversizedRecord: string;
  readonly limitError: string;
  decode(source: RecordSource, limit?: boolean): Stream.Stream<JsonPersonType, unknown>;
}

const ndjsonText =
  '{"name":"Ada","age":36}\n{"name":"Grace","age":45}\n{"name":"Linus","age":28}\n';
const arrayText = '[{"name":"Ada","age":36},{"name":"Grace","age":45},{"name":"Linus","age":28}]';

const formats: readonly RecordFormat[] = [
  {
    name: "NDJSON",
    contentType: "application/x-ndjson",
    expected: "application/x-ndjson or application/jsonl",
    text: ndjsonText,
    firstRecord: '{"name":"Ada","age":36}\n',
    badRecord: '{"name":"Ada","age":"old"}\n',
    oversizedRecord: '{"name":"Ada","age":36}\n',
    limitError: "NdjsonError",
    decode: (source, limit = false) => importNdjson(source, limit ? { maxLineBytes: 16 } : {}),
  },
  {
    name: "JSON array",
    contentType: "application/json",
    expected: "application/json",
    text: arrayText,
    firstRecord: '[{"name":"Ada","age":36},',
    badRecord: '[{"name":"Ada","age":"old"}]',
    oversizedRecord: '[{"name":"Ada","age":36}]',
    limitError: "JsonArrayError",
    decode: (source, limit = false) => importJsonArray(source, limit ? { maxElementSize: 16 } : {}),
  },
];

describe.each(formats)("$name record import", (format) => {
  it("decodes records from a request body", async () => {
    expect(await rows(format.decode(request(format.text, format.contentType)))).toEqual(people);
  });

  it("decodes records split across byte chunks", async () => {
    const body = request(chunked(format.text, 3), format.contentType);
    expect(await rows(format.decode(body))).toEqual(people);
  });

  it("yields the first record before the body ends", async () => {
    const body = request(openBody(format.firstRecord), format.contentType);
    const head = await Effect.runPromise(format.decode(body).pipe(Stream.runHead));
    expect(Option.getOrThrow(head)).toEqual(people[0]);
  });

  it("rejects any other media type", async () => {
    const rejected = await failure(format.decode(request(format.text, "text/plain")));
    expect(rejected).toBeInstanceOf(RecordImportRejected);
    expect(rejected).toMatchObject({
      _tag: "RecordImportRejected",
      message: `Expected ${format.expected} body`,
    });
  });

  it("keeps schema failures and reports an oversized record", async () => {
    const invalid = format.decode(request(format.badRecord, format.contentType));
    expect(await failure(invalid)).toMatchObject({ _tag: "SchemaError" });
    const oversized = format.decode(request(format.oversizedRecord, format.contentType), true);
    expect(await failure(oversized)).toMatchObject({ _tag: format.limitError });
  });
});

describe("NDJSON record import", () => {
  it("also accepts the application/jsonl media type", async () => {
    expect(await rows(importNdjson(request(ndjsonText, "application/jsonl")))).toEqual(people);
  });

  it("skips empty lines only when asked", async () => {
    const text = '{"name":"Ada","age":36}\n\n{"name":"Grace","age":45}\n';
    expect(await failure(importNdjson(request(text, "application/x-ndjson")))).toMatchObject({
      _tag: "NdjsonError",
      reason: "InvalidJson",
    });
    const skipped = importNdjson(request(text, "application/x-ndjson"), {
      ignoreEmptyLines: true,
    });
    expect(await rows(skipped)).toEqual(people.slice(0, 2));
  });

  it("counts line limits in UTF-8 bytes", async () => {
    // The line is 14 UTF-16 code units but 26 UTF-8 bytes: six "€" are 18 bytes.
    const body = request('{"n":"€€€€€€"}\n', "application/x-ndjson");
    const error = await failure(importNdjson(body, { maxLineBytes: 16 }));
    expect(error).toMatchObject({ _tag: "NdjsonError", reason: "LineTooLarge" });
  });
});

describe("JSON array record import", () => {
  it("reads the array selected by a JSON pointer", async () => {
    const text = '{"items":[{"name":"Ada","age":36}],"total":1}';
    expect(
      await rows(importJsonArray(request(text, "application/json"), { pointer: "/items" })),
    ).toEqual([people[0]]);
  });
});
