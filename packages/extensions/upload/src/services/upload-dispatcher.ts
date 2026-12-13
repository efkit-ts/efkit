import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus, HandlerClass } from "@efkit/events";
import type { UploadPlan } from "../types/upload.js";
import { UploadRequest } from "./upload-request.js";

/** How one upload route dispatches its file events. */
export interface UploadRoutePlan {
  readonly storage: HandlerClass;
  readonly owner: ModuleClass;
  readonly plan: UploadPlan;
}

/**
 * The file events of a module's upload routes. A route handler is built before
 * the event bus that dispatches it, so it holds the dispatcher and the
 * dispatcher receives the bus when the application starts.
 */
export class UploadDispatcher {
  #bus: EventBus | undefined;

  constructor(private readonly routes: ReadonlyMap<object, UploadRoutePlan>) {}

  connect(bus: EventBus): void {
    this.#bus = bus;
  }

  /** The storage `MultipartUploads` reads for a request to `route`. */
  open(route: object): UploadRequest {
    const { storage, owner, plan } = this.routes.get(route) ?? {};
    if (this.#bus === undefined || storage === undefined || owner === undefined || !plan) {
      throw new Error("Upload route is not registered with @UseUpload");
    }
    return new UploadRequest(this.#bus, storage, owner, plan);
  }
}
