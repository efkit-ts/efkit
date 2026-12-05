import type { Schema } from "effect";
import type { HttpServerError } from "effect/http";
import { Stream } from "effect";
import { Csv } from "effect/encoding";
import type { CsvImportOptions, RecordSource } from "../types/record-import.js";
import { RecordImportRejected } from "../errors/record-import-rejected.js";
import { recordBytes } from "../upload/record-bytes.js";

const defaultRecordSize = 1_048_576;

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
    return recordBytes(source, ["text/csv"]).pipe(
      Stream.pipeThroughChannelOrFail(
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
