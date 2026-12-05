import { Cause, Effect, Exit, Option, Schema, Stream } from "effect";
import { HttpServerRequest } from "effect/http";
import { describe, expect, it } from "vitest";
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
