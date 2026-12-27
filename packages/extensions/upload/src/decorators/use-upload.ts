import type { LazyOptions } from "@efkit/core";
import type { ModuleClass } from "@efkit/core/contracts";
import type { DeclaredResponse } from "@efkit/schema";
import type * as HttpRouter from "effect/http/HttpRouter";
import type * as Schema from "effect/Schema";
import { UseModule } from "@efkit/core";
import { createDecorator, metadata } from "@efkit/core/extension";
import { EventModule } from "@efkit/events";
import { Post, UseHttp } from "@efkit/http";
import { schemaMetadata } from "@efkit/schema";
import { Response } from "@efkit/schema/http";
import type { UseUploadOptions } from "../types/upload.js";
import { UploadLifecycle } from "../events/upload-lifecycle.js";
import { UploadRoute } from "../services/upload-route.js";
import { UploadStorageHandler } from "../services/upload-storage-handler.js";
import { UploadModule } from "../upload.module.js";

interface UploadStatics {
  readonly path: string;
  /** The response the module declares below the decorator. */
  readonly response: DeclaredResponse | undefined;
}

function check(options: UseUploadOptions): UseUploadOptions {
  const { adapter, allowedMimeTypes, directory, field, maxFileSize } = options;
  if (field !== undefined && (typeof field !== "string" || field === "")) {
    throw new TypeError("Upload field must be a non-empty string");
  }
  if (maxFileSize !== undefined && (!Number.isSafeInteger(maxFileSize) || maxFileSize <= 0)) {
    throw new TypeError("Upload maxFileSize must be a positive integer of bytes");
  }
  if (
    allowedMimeTypes !== undefined &&
    (!Array.isArray(allowedMimeTypes) ||
      allowedMimeTypes.some((type) => typeof type !== "string" || type === ""))
  ) {
    throw new TypeError("Upload allowedMimeTypes must be an array of MIME types");
  }
  if (adapter !== undefined && directory !== undefined) {
    throw new TypeError("UseUpload takes an adapter or a directory, not both");
  }
  if (adapter === undefined && (typeof directory !== "string" || directory === "")) {
    throw new TypeError("UseUpload requires an adapter token or a trusted directory");
  }
  return options;
}

/** The response the module declares for the route: its one success response, else its first. */
function responseOf(target: ModuleClass): DeclaredResponse | undefined {
  const declared = metadata.get(schemaMetadata.responses, target) ?? [];
  return declared.find((item) => item.status !== undefined && item.status < 300) ?? declared[0];
}

const upload = createDecorator<UseUploadOptions, UploadStatics, UseUploadOptions>({
  name: "UseUpload",
  input: "statics-first",
  defaults: {},
  check,
  decorate: (options, { path, response }) => {
    class UploadFileHandler extends UploadStorageHandler {}

    class UploadHttpRoute extends UploadRoute {}

    Object.defineProperty(UploadHttpRoute, "name", {
      value: `UploadRoute POST ${path}`,
      configurable: true,
    });
    Post(path as HttpRouter.PathInput)(UploadHttpRoute);
    const applied: DeclaredResponse[] = [];
    let kind: "default" | "json" | "raw" = "default";
    if (response !== undefined) {
      const media = (response.contentType ?? "application/json")
        .split(";")[0]!
        .trim()
        .toLowerCase();
      kind = media === "application/json" || media.endsWith("+json") ? "json" : "raw";
      Response(response.model as Schema.Constraint, {
        ...(response.status === undefined ? {} : { status: response.status }),
        ...(response.contentType === undefined ? {} : { contentType: response.contentType }),
      })(UploadHttpRoute);
      applied.push(response);
    }
    // Middleware and error handlers are read now: they register handlers.
    const { middleware, errorHandlers } = options.known?.value ?? {};
    return [
      UseModule(
        UploadModule.configure(function* () {
          const settings = yield* options;
          if (!options.known && (settings.middleware || settings.errorHandlers)) {
            throw new TypeError(
              "UseUpload reads middleware and errorHandlers when it is decorated: pass them in plain options",
            );
          }
          return {
            route: UploadHttpRoute,
            storage: UploadFileHandler,
            response: kind,
            applied,
            settings,
          };
        }),
      ),
      UseModule(
        EventModule.configure({
          handlers: [UploadFileHandler],
          lifecycle: UploadLifecycle,
          ...(middleware === undefined ? {} : { middleware }),
        }),
        { shared: true },
      ),
      UseHttp({
        handlers: [UploadHttpRoute],
        ...(errorHandlers === undefined ? {} : { errorHandlers }),
      }),
    ];
  },
});

/**
 * `@UseUpload(path, options?)` registers a POST route that streams each file
 * of the multipart field through `UploadLifecycle` and into storage. A
 * `@Response(Model, { status, contentType })` declared below it shapes the
 * route's response.
 */
export function UseUpload(path: string, options?: LazyOptions<UseUploadOptions>) {
  if (
    typeof path !== "string" ||
    !path.startsWith("/") ||
    path.includes("//") ||
    /[;?#{}*:\\%\s]/.test(path) ||
    path.split("/").some((part) => part === "." || part === "..")
  ) {
    throw new TypeError("Upload route must be a literal absolute path");
  }
  return (target: ModuleClass): void => {
    upload({ path, response: responseOf(target) }, options)(target);
  };
}
