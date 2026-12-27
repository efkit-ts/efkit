import type * as Arr from "effect/Array";
import type * as Channel from "effect/Channel";
import type * as Encoding from "effect/encoding";
import type * as HttpServerError from "effect/http/HttpServerError";
import type * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import type {
  CsvImportOptions,
  JsonArrayImportOptions,
  NdjsonImportOptions,
  RecordSource,
} from "../types/record-import.js";
import { RecordImportRejected } from "../errors/record-import-rejected.js";
import { recordBytes } from "../upload/record-bytes.js";

const defaultRecordSize = 1_048_576;
const encoding = () => Effect.promise(() => import("effect/encoding"));

type SourceError<E> = E | RecordImportRejected | HttpServerError.HttpServerError;

function importRecords<E, A, EX, R>(
  source: RecordSource<E>,
  contentTypes: readonly string[],
  channel: Channel.Channel<
    Arr.NonEmptyReadonlyArray<A>,
    EX,
    unknown,
    Arr.NonEmptyReadonlyArray<Uint8Array>,
    SourceError<E>,
    unknown,
    R
  >,
): Stream.Stream<A, EX | SourceError<E>, R> {
  return recordBytes(source, contentTypes).pipe(Stream.pipeThroughChannelOrFail(channel));
}

export class RecordImports {
  csv<S extends Schema.Constraint, E = never>(
    source: RecordSource<E>,
    schema: S,
    options: CsvImportOptions = {},
  ): Stream.Stream<
    S["Type"],
    | E
    | RecordImportRejected
    | HttpServerError.HttpServerError
    | Encoding.Csv.CsvError
    | Schema.SchemaError,
    S["DecodingServices"]
  > {
    return Stream.unwrap(
      Effect.map(encoding(), ({ Csv }) =>
        importRecords(
          source,
          ["text/csv"],
          Csv.decodeSchema(schema)<SourceError<E>>({
            headers: options.headers ?? true,
            maxRecordSize: options.maxRecordSize ?? defaultRecordSize,
            ...(options.delimiter === undefined ? {} : { delimiter: options.delimiter }),
            ...(options.ignoreEmptyLines === undefined
              ? {}
              : { ignoreEmptyLines: options.ignoreEmptyLines }),
          }),
        ),
      ),
    );
  }

  ndjson<S extends Schema.Constraint, E = never>(
    source: RecordSource<E>,
    schema: S,
    options: NdjsonImportOptions = {},
  ): Stream.Stream<
    S["Type"],
    | E
    | RecordImportRejected
    | HttpServerError.HttpServerError
    | Encoding.Ndjson.NdjsonError
    | Schema.SchemaError,
    S["DecodingServices"]
  > {
    return Stream.unwrap(
      Effect.map(encoding(), ({ Ndjson }) =>
        importRecords(
          source,
          ["application/x-ndjson", "application/jsonl"],
          Ndjson.decodeSchema(schema)<SourceError<E>>({
            maxLineBytes: options.maxLineBytes ?? defaultRecordSize,
            ...(options.ignoreEmptyLines === undefined
              ? {}
              : { ignoreEmptyLines: options.ignoreEmptyLines }),
          }),
        ),
      ),
    );
  }

  jsonArray<S extends Schema.Constraint, E = never>(
    source: RecordSource<E>,
    schema: S,
    options: JsonArrayImportOptions = {},
  ): Stream.Stream<
    S["Type"],
    | E
    | RecordImportRejected
    | HttpServerError.HttpServerError
    | Encoding.JsonArray.JsonArrayError
    | Schema.SchemaError,
    S["DecodingServices"]
  > {
    return Stream.unwrap(
      Effect.map(encoding(), ({ JsonArray }) =>
        importRecords(
          source,
          ["application/json"],
          JsonArray.decodeSchema(schema)<SourceError<E>>({
            maxElementSize: options.maxElementSize ?? defaultRecordSize,
            ...(options.pointer === undefined ? {} : { pointer: options.pointer }),
            ...(options.maxDepth === undefined ? {} : { maxDepth: options.maxDepth }),
          }),
        ),
      ),
    );
  }
}
