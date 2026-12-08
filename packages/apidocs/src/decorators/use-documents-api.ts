import type { ModuleClass } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import type { HttpRouter } from "effect/http";
import { createToken, ModuleInfo, serviceKey, UseLayer } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import { Get, UseHttp } from "@efkit/http";
import { Effect, Predicate } from "effect";
import { HttpServerError, HttpServerResponse } from "effect/http";
import type { ApiAdapter, ApiDoc, UseDocumentsApiOptions } from "../types/api-doc.js";

export function UseDocumentsApi(options: UseDocumentsApiOptions) {
  const { adapter, baseSpecs, middleware, errorHandlers } = options;
  const path = typeof options.path === "string" ? decodePath(options.path) : undefined;
  if (
    path === undefined ||
    !path.startsWith("/") ||
    path.includes("//") ||
    /[%?#;*{}:\\\s]/.test(path) ||
    /(?:^|\/)\.{1,2}(?=\/|$)/.test(path)
  ) {
    throw new TypeError("API documentation route must be an exact absolute HTTP path");
  }
  if (baseSpecs !== undefined && !Predicate.isObject(baseSpecs)) {
    throw new TypeError("API documentation baseSpecs must be a JSON object");
  }

  const docToken = createToken<ApiDoc>(`api-doc:${path}`);
  class ApiDocumentHandler {
    // This handler is provided once per registration and application.
    #document: string | Promise<string> | undefined;

    constructor(
      private readonly docs: ApiDoc,
      private readonly generator: ApiAdapter,
    ) {}

    *handle({ request }: HttpEventContext) {
      // Effect's router also matches normalized spellings, such as a missing trailing slash.
      if (decodePath(request.url.split("?", 1)[0]!) !== path) {
        return yield* new HttpServerError.HttpServerError({
          reason: new HttpServerError.RouteNotFound({ request }),
        });
      }
      const cached = (this.#document ??= Promise.resolve()
        .then(() => this.generator.generate(this.docs, baseSpecs))
        .then(serializeDocument)
        .then(
          (serialized) => (this.#document = serialized),
          (cause: unknown) => {
            this.#document = undefined;
            throw cause;
          },
        ));
      const body =
        typeof cached === "string"
          ? cached
          : // @effect-diagnostics-next-line unknownInEffectCatch:off
            yield* Effect.tryPromise({ try: () => cached, catch: (cause) => cause });
      return HttpServerResponse.text(body, { contentType: "application/json" });
    }
  }
  Get(path as HttpRouter.PathInput)(ApiDocumentHandler);
  return (owner: ModuleClass): void => {
    applyDecorators(
      UseLayer({
        token: docToken,
        *use() {
          const { graph } = yield* serviceKey(ModuleInfo);
          return Object.freeze({ graph, owner });
        },
      }),
      UseLayer({
        token: ApiDocumentHandler,
        *use() {
          return new ApiDocumentHandler(yield* serviceKey(docToken), yield* serviceKey(adapter));
        },
      }),
      UseHttp({
        handlers: [ApiDocumentHandler],
        absolutePaths: true,
        documented: false,
        ...(middleware !== undefined && { middleware }),
        ...(errorHandlers !== undefined && { errorHandlers }),
      }),
    )(owner);
  };
}

function decodePath(path: string): string | undefined {
  try {
    return decodeURI(path);
  } catch {
    return undefined;
  }
}

function serializeDocument(document: unknown): string {
  if (!Predicate.isObject(document)) {
    throw new TypeError("API adapter must generate a JSON object");
  }
  const body = JSON.stringify(document, null, 2);
  if (!body?.startsWith("{")) {
    throw new TypeError("API adapter must serialize to a JSON object");
  }
  return body;
}
