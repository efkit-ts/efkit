import type { Array as Arr, Channel, Schema } from "effect";
import type { HttpServerError } from "effect/http";
import { Stream } from "effect";
import { Csv, JsonArray, Ndjson } from "effect/encoding";
import type {
  CsvImportOptions,
  JsonArrayImportOptions,
  NdjsonImportOptions,
  RecordSource,
} from "../types/record-import.js";
import { RecordImportRejected } from "../errors/record-import-rejected.js";
import { recordBytes } from "../upload/record-bytes.js";

const defaultRecordSize = 1_048_576;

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
    E | RecordImportRejected | HttpServerError.HttpServerError | Csv.CsvError | Schema.SchemaError,
    S["DecodingServices"]
  > {
    return importRecords(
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
    | Ndjson.NdjsonError
    | Schema.SchemaError,
    S["DecodingServices"]
  > {
    return importRecords(
      source,
      ["application/x-ndjson", "application/jsonl"],
      Ndjson.decodeSchema(schema)<SourceError<E>>({
        maxLineBytes: options.maxLineBytes ?? defaultRecordSize,
        ...(options.ignoreEmptyLines === undefined
          ? {}
          : { ignoreEmptyLines: options.ignoreEmptyLines }),
      }),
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
    | JsonArray.JsonArrayError
    | Schema.SchemaError,
    S["DecodingServices"]
  > {
    return importRecords(
      source,
      ["application/json"],
      JsonArray.decodeSchema(schema)<SourceError<E>>({
        maxElementSize: options.maxElementSize ?? defaultRecordSize,
        ...(options.pointer === undefined ? {} : { pointer: options.pointer }),
        ...(options.maxDepth === undefined ? {} : { maxDepth: options.maxDepth }),
      }),
    );
  }
}
