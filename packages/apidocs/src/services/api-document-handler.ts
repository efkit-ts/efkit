import type { ModuleInfo } from "@efkit/core";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import type { ApiAdapter, ApiSpec } from "../types/api-document.js";
import { readApiDoc } from "./read-api-doc.js";

export class ApiDocumentHandler {
  #document: string | Promise<string> | undefined;

  constructor(
    private readonly adapter: ApiAdapter,
    private readonly info: ModuleInfo,
    private readonly baseSpecs: ApiSpec | undefined,
  ) {}

  *handle() {
    const document = (this.#document ??= Promise.resolve()
      .then(() => {
        const docs = readApiDoc(
          this.info.graph,
          (handler) => handler.prototype instanceof ApiDocumentHandler,
        );
        return this.adapter.generate(docs, this.baseSpecs);
      })
      .then((value) => {
        const json = JSON.stringify(value, null, 2);
        if (json === undefined) {
          throw new TypeError("Document adapter did not produce JSON");
        }
        this.#document = json;
        return json;
      })
      .catch((error: unknown) => {
        this.#document = undefined;
        throw error;
      }));
    const json =
      typeof document === "string"
        ? document
        : // @effect-diagnostics-next-line unknownInEffectCatch:off
          yield* Effect.tryPromise({ try: () => document, catch: (error) => error });
    return HttpServerResponse.text(json, { contentType: "application/json" });
  }
}
