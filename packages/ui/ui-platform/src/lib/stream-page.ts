import { Effect, Stream } from "effect";
import { HttpServerResponse } from "effect/http";
import type { UiPlatformContract, UiView } from "../types/ui.js";
import { uiDocumentTemplate } from "./ui-document-template.js";

/**
 * The page as a streaming response: the shell goes out as soon as the runtime wrote it. A shell
 * that failed is thrown before any byte was sent, so the page's error path still answers.
 */
export const streamPage = (renderer: UiPlatformContract, view: UiView, payload: unknown) =>
  Effect.gen(function* () {
    const abort = new AbortController();
    // A component that throws is a defect: the failure keeps its identity for the error page to match.
    const { body, error } = yield* Effect.promise(async () => {
      const rendering = renderer.stream?.(view, uiDocumentTemplate(payload), abort.signal);
      if (!rendering) {
        throw new Error("The UI platform does not stream");
      }
      return await rendering;
    });
    if (error !== undefined) {
      return yield* Effect.die(error);
    }
    // The client going away ends the stream, which aborts what the runtime still waits on.
    return HttpServerResponse.stream(
      Stream.fromReadableStream({ evaluate: () => body, onError: (cause) => cause }).pipe(
        Stream.ensuring(Effect.sync(() => abort.abort())),
      ),
      { contentType: "text/html; charset=utf-8" },
    );
  });
