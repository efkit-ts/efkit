import type { Schema } from "effect";
import { Stream } from "effect";
import { Csv, JsonArray, Ndjson } from "effect/encoding";
import { HttpServerResponse } from "effect/http";
import type { CsvExportOptions } from "../types/record-export.js";

/** A schema whose encoding needs no service: a response body runs without a service context. */
type Encodable = Schema.Constraint & { readonly EncodingServices: never };

/** Streams `rows` encoded by `channel` as the response body; a failure surfaces while it is consumed. */
export class RecordExports {
  csv<S extends Encodable, E>(
    rows: Stream.Stream<S["Type"], E>,
    schema: S,
    options: CsvExportOptions = {},
  ): HttpServerResponse.HttpServerResponse {
    return HttpServerResponse.stream(
      rows.pipe(
        Stream.pipeThroughChannelOrFail(
          Csv.encodeSchema(schema)<E>({
            headers: options.headers ?? true,
            ...(options.columns === undefined
              ? {}
              : { columns: options.columns as Csv.EncodeSchemaOptions<S>["columns"] }),
            ...(options.delimiter === undefined ? {} : { delimiter: options.delimiter }),
          }),
        ),
      ),
      { contentType: "text/csv; charset=utf-8" },
    );
  }

  ndjson<S extends Encodable, E>(
    rows: Stream.Stream<S["Type"], E>,
    schema: S,
  ): HttpServerResponse.HttpServerResponse {
    return HttpServerResponse.stream(
      rows.pipe(Stream.pipeThroughChannelOrFail(Ndjson.encodeSchema(schema)<E>())),
      { contentType: "application/x-ndjson" },
    );
  }

  jsonArray<S extends Encodable, E>(
    rows: Stream.Stream<S["Type"], E>,
    schema: S,
  ): HttpServerResponse.HttpServerResponse {
    return HttpServerResponse.stream(
      rows.pipe(Stream.pipeThroughChannelOrFail(JsonArray.encodeSchema(schema)<E>())),
      { contentType: "application/json" },
    );
  }
}
