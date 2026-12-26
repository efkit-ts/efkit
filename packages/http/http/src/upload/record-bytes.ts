import type * as HttpServerError from "effect/http/HttpServerError";
import * as Stream from "effect/Stream";
import type { RecordSource } from "../types/record-import.js";
import { RecordImportRejected } from "../errors/record-import-rejected.js";

export function recordBytes<E>(
  source: RecordSource<E>,
  contentTypes: readonly string[],
): Stream.Stream<Uint8Array, E | RecordImportRejected | HttpServerError.HttpServerError> {
  if (Stream.isStream(source)) {
    return source;
  }
  const actual = source.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
  return actual !== undefined && contentTypes.includes(actual)
    ? source.stream
    : Stream.fail(
        new RecordImportRejected({ message: `Expected ${contentTypes.join(" or ")} body` }),
      );
}
