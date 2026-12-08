import type { ModuleInfo } from "@efkit/core";
import { Cache, Duration, Effect, Exit } from "effect";
import { HttpServerResponse } from "effect/http";
import type { ApiAdapter, ApiSpec } from "../types/api-document.js";
import { readApiDoc } from "./read-api-doc.js";

export class ApiDocumentHandler {
  constructor(private readonly documents: Cache.Cache<void, string, unknown>) {}

  static make(adapter: ApiAdapter, info: ModuleInfo, baseSpecs: ApiSpec | undefined) {
    return Cache.makeWith<void, string, unknown>(
      () =>
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        Effect.tryPromise({
          async try() {
            const docs = readApiDoc(
              info.graph,
              (handler) => handler.prototype instanceof ApiDocumentHandler,
            );
            const json = JSON.stringify(await adapter.generate(docs, baseSpecs), null, 2);
            if (json === undefined) {
              throw new TypeError("Document adapter did not produce JSON");
            }
            return json;
          },
          catch: (error) => error,
        }),
      {
        capacity: 1,
        timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero),
      },
    ).pipe(Effect.map((documents) => new this(documents)));
  }

  *handle() {
    const json = yield* Cache.get(this.documents, undefined);
    return HttpServerResponse.text(json, { contentType: "application/json" });
  }
}
