import type { Stream } from "effect";
import type { HttpServerRequest } from "effect/http";

export type RecordSource<E = never> =
  | HttpServerRequest.HttpServerRequest
  | Stream.Stream<Uint8Array, E>;

export interface CsvImportOptions {
  readonly headers?: boolean;
  readonly delimiter?: string;
  readonly maxRecordSize?: number;
  readonly ignoreEmptyLines?: boolean;
}
