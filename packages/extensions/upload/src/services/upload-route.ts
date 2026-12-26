import type { MultipartUpload, RouteContext } from "@efkit/http";
import { MultipartUploads } from "@efkit/http";
import * as Effect from "effect/Effect";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import type { UploadDispatcher } from "./upload-dispatcher.js";

type Rejected = { readonly message: string };
type Outcome =
  | { readonly done: MultipartUpload }
  | { readonly rejected: HttpServerResponse.HttpServerResponse };

function isRejected(error: unknown): error is Rejected {
  return (
    typeof error === "object" &&
    error !== null &&
    "_tag" in error &&
    error._tag === "UploadRejected" &&
    "message" in error &&
    typeof error.message === "string"
  );
}

function rejection(message: string, status: number) {
  return HttpServerResponse.json({ error: { name: "UploadRejected", message } }, { status });
}

const privateFields = new Set(["field", "key"]);

/** The default response entry: name, content type, size and the detected type. The storage key stays private. */
function entry(saved: unknown, detectedMimeType: string | undefined): unknown {
  if (typeof saved !== "object" || saved === null) {
    return saved;
  }
  const fields = Object.fromEntries(
    Object.entries(saved).filter(([key]) => !privateFields.has(key)),
  );
  return detectedMimeType === undefined ? fields : { ...fields, detectedMimeType };
}

/** The POST route `UseUpload` registers: it streams each file through `UploadLifecycle` and answers with the files. */
export class UploadRoute {
  constructor(private readonly dispatcher: UploadDispatcher) {}

  *handle(context: RouteContext) {
    const request = this.dispatcher.open(this.constructor);
    const outcome: Outcome = yield* new MultipartUploads()
      .process({
        parts: request.parts(context.request.multipartStream),
        storage: request,
        limits: request.plan.limits,
      })
      .pipe(
        Effect.map((done): Outcome => ({ done })),
        // `MultipartUploads` reports one error for every limit; only the file type answers 415.
        Effect.catchIf(isRejected, (error) =>
          Effect.map(
            rejection(error.message, /file type/i.test(error.message) ? 415 : 413),
            (rejected): Outcome => ({ rejected }),
          ),
        ),
      );
    if ("rejected" in outcome) {
      return outcome.rejected;
    }
    const files = request.files.map(
      (file, index) =>
        file.response ?? entry(file.result, outcome.done.files[index]?.detectedMimeType),
    );
    if (files.length === 0) {
      return yield* rejection(`No file in field "${request.plan.field}"`, 400);
    }
    if (request.plan.response === "json") {
      return { files, fields: outcome.done.fields };
    }
    if (request.plan.response === "raw") {
      if (files.length !== 1) {
        const error = new TypeError("A response that is not JSON requires exactly one file");
        return yield* Effect.fail(error);
      }
      return files[0];
    }
    return yield* HttpServerResponse.json({ files }, { status: 201 });
  }
}
