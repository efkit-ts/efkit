import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus, HandlerClass } from "@efkit/events";
import type * as Multipart from "effect/http/Multipart";
import { FileStorage } from "@efkit/storage";
import * as Effect from "effect/Effect";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import type { SavedUpload, UploadContext, UploadPlan } from "../types/upload.js";

/** What one saved file leaves behind for the route: its selected name, the handler's result and its response entry. */
export interface SavedUploadEvent {
  readonly name: string;
  readonly result: unknown;
  readonly response: unknown;
}

/**
 * The storage of one upload request. `MultipartUploads` hands it each file's
 * bytes; it runs `UploadLifecycle` for the file and returns the saved key, so
 * a failure in any stage fails the multipart processing and rolls back every
 * file of the request.
 */
export class UploadRequest extends FileStorage<never> {
  readonly #saved: SavedUploadEvent[] = [];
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

  /** The files this request saved, in upload order. */
  get files(): readonly SavedUploadEvent[] {
    return this.#saved;
  }

  override save(content: Stream.Stream<Uint8Array, unknown>) {
    const part = this.#part;
    const { bus, storage, owner } = this;
    const saved = this.#saved;
    return Effect.gen(function* () {
      if (part === undefined) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new Error("Upload storage requires the file part in flight"));
      }
      const scope = yield* Scope.Scope;
      // The event runs on a context of its own: middleware and handler reach
      // the selected name and the response entry through these accessors.
      const state = { name: part.name, response: undefined as unknown };
      const context: Omit<UploadContext, "event" | "module"> = {
        input: { field: part.key, name: part.name, contentType: part.contentType, content },
        scope,
        store: undefined!,
        result: undefined,
        get name() {
          return state.name;
        },
        set name(name: string) {
          state.name = name;
        },
        get response() {
          return state.response;
        },
        set response(response: unknown) {
          state.response = response;
        },
      };
      const dispatch = bus.dispatchContextEffect<UploadContext>(
        storage,
        (store) => Object.assign(context, { store }),
        { source: "upload", module: owner },
      );
      const result = yield* dispatch;
      saved.push({ name: state.name, result, response: state.response });
      return result === undefined ? "" : (result as SavedUpload).key;
    });
  }
}
