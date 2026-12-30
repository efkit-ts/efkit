import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus, HandlerClass } from "@efkit/events";
import type * as Multipart from "effect/http/Multipart";
import { FileStorage } from "@efkit/storage";
import * as Effect from "effect/Effect";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import type { UploadContext, UploadFile, UploadPlan } from "../types/upload.js";

interface RawUpload {
  readonly field: string;
  readonly name: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

/**
 * The storage of one upload request. `MultipartUploads` hands it each file's
 * bytes; it buffers them for the single `UploadLifecycle` run that saves every
 * file and runs middleware once for the request.
 */
export class UploadRequest extends FileStorage<never> {
  readonly #raw: RawUpload[] = [];
  #part: Multipart.File | undefined;

  constructor(
    private readonly bus: EventBus,
    private readonly storage: HandlerClass,
    private readonly owner: ModuleClass,
    readonly plan: UploadPlan,
  ) {
    super();
  }

  /** The parts to read: fields and the selected field's files. Each file is remembered for the storage call that follows it. */
  parts(parts: Stream.Stream<Multipart.Part, Multipart.MultipartError>) {
    const field = this.plan.field;
    return Stream.filter(parts, (part) => part._tag === "Field" || part.key === field).pipe(
      Stream.tap((part) =>
        Effect.sync(() => {
          if (part._tag === "File") {
            this.#part = part;
          }
        }),
      ),
    );
  }

  /** Runs the single `UploadLifecycle` event for this request, with every file and multipart field. */
  run(fields: Readonly<Record<string, string | readonly string[]>>) {
    const raw = this.#raw;
    const { bus, storage, owner } = this;
    return Effect.gen(function* () {
      const scope = yield* Scope.Scope;
      const files: UploadFile[] = raw.map((item) => ({
        field: item.field,
        name: item.name,
        contentType: item.contentType,
        content: Stream.make(item.bytes),
        key: undefined,
        size: undefined,
        response: undefined,
      }));
      const input = { files, fields };
      const context: Omit<UploadContext, "event" | "module"> = {
        input,
        scope,
        store: undefined!,
        result: undefined,
        files,
        fields,
      };
      yield* bus.dispatchContextEffect<UploadContext>(
        storage,
        (store) => Object.assign(context, { store }),
        { source: "upload", module: owner },
      );
      return context;
    });
  }

  override save(content: Stream.Stream<Uint8Array, unknown>) {
    const part = this.#part;
    const raw = this.#raw;
    return Effect.gen(function* () {
      if (part === undefined) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new Error("Upload storage requires the file part in flight"));
      }
      const chunks: Uint8Array[] = [];
      yield* Stream.runForEach(content, (chunk) =>
        Effect.sync(() => {
          chunks.push(chunk);
        }),
      );
      const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      raw.push({
        field: part.key,
        name: part.name,
        contentType: part.contentType,
        bytes,
      });
      return "";
    });
  }
}
