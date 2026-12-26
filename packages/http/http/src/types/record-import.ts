import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import type * as Stream from "effect/Stream";

export type RecordSource<E = never> =
  | HttpServerRequest.HttpServerRequest
  | Stream.Stream<Uint8Array, E>;

export interface CsvImportOptions {
  readonly headers?: boolean;
  readonly delimiter?: string;
  readonly maxRecordSize?: number;
  readonly ignoreEmptyLines?: boolean;
}

export interface NdjsonImportOptions {
  readonly maxLineBytes?: number;
  readonly ignoreEmptyLines?: boolean;
}

export interface JsonArrayImportOptions {
  readonly pointer?: string;
  readonly maxDepth?: number;
  readonly maxElementSize?: number;
}
