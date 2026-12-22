import { Context, Effect, Schema, SchemaGetter, Stream } from "effect";
import { HttpServerResponse } from "effect/http";
import { describe, expect, expectTypeOf, it } from "vitest";
import { RecordExports } from "../src/index.js";

const Person = Schema.Struct({ name: Schema.String, age: Schema.Number });
const exports = new RecordExports();
const rows = Stream.make({ name: "Ada", age: 36 }, { name: "Smith, Jo", age: 45 });

async function body(response: HttpServerResponse.HttpServerResponse) {
  const web = HttpServerResponse.toWeb(response);
  return { text: await web.text(), contentType: web.headers.get("content-type") };
}

describe("record export responses", () => {
  it("streams CSV with a header row and CRLF line breaks", async () => {
    const response = exports.csv(rows, Person);
    expectTypeOf(response).toEqualTypeOf<HttpServerResponse.HttpServerResponse>();
    expect(await body(response)).toEqual({
      text: 'name,age\r\nAda,36\r\n"Smith, Jo",45\r\n',
      contentType: "text/csv; charset=utf-8",
    });
  });

  it("reorders CSV columns and omits the header on request", async () => {
    expect((await body(exports.csv(rows, Person, { columns: ["age", "name"] }))).text).toBe(
      'age,name\r\n36,Ada\r\n45,"Smith, Jo"\r\n',
    );
    expect((await body(exports.csv(rows, Person, { headers: false }))).text).toBe(
      'Ada,36\r\n"Smith, Jo",45\r\n',
    );
  });

  it("streams one JSON value per line", async () => {
    expect(await body(exports.ndjson(rows, Person))).toEqual({
      text: '{"name":"Ada","age":36}\n{"name":"Smith, Jo","age":45}\n',
      contentType: "application/x-ndjson",
    });
  });

  it("streams a JSON array", async () => {
    const { text, contentType } = await body(exports.jsonArray(rows, Person));
    expect(JSON.parse(text)).toEqual([
      { name: "Ada", age: 36 },
      { name: "Smith, Jo", age: 45 },
    ]);
    expect(contentType).toBe("application/json");
  });

  it("rejects consumption of the body when a row fails", async () => {
    const failure = new Error("row failed");
    const broken = Stream.make({ name: "Ada", age: 36 }).pipe(Stream.concat(Stream.fail(failure)));
    for (const response of [
      exports.csv(broken, Person),
      exports.ndjson(broken, Person),
      exports.jsonArray(broken, Person),
    ]) {
      await expect(body(response)).rejects.toThrow("row failed");
    }
  });

  it("rejects a schema whose encoding needs a service", async () => {
    class Codec extends Context.Service<Codec, { readonly prefix: string }>()("test/Codec") {}
    const needsService = Person.pipe(
      Schema.encode({
        decode: SchemaGetter.passthrough(),
        encode: SchemaGetter.transformEffect((person: { name: string; age: number }) =>
          Effect.map(Codec, () => person),
        ),
      }),
    );
    // @ts-expect-error A response body has no service context, so its schema must encode without one.
    const response = exports.csv(rows, needsService);
    await expect(body(response)).rejects.toThrow();
  });
});
