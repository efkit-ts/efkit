import { Effect, Stream } from "effect";
import { HttpServerResponse } from "effect/http";
import type { PageHead, UiPlatformContract, UiView } from "../types/ui.js";
import { uiDocumentTemplate } from "./ui-document-template.js";

const streamClosed = "efkit.ui.stream.closed";

/**
 * The page as a streaming response: the shell goes out as soon as the runtime wrote it. A shell
 * that failed is thrown before any byte was sent, so the page's error path still answers.
 */
export const streamPage = (
  renderer: UiPlatformContract,
  view: UiView,
  payload: unknown,
  head?: PageHead,
) => {
  const abort = new AbortController();
  return Effect.flatMap(
    Effect.promise(async () => {
      const rendering = renderer.stream?.(
        view,
        uiDocumentTemplate(payload, renderer.lang, head),
        abort.signal,
      );
      if (!rendering) {
        throw new Error("The UI platform does not stream");
      }
      return await rendering;
    }),
    ({ body, error }) =>
      error !== undefined
        ? Effect.die(error)
        : Effect.succeed(
            HttpServerResponse.stream(
              Stream.fromReadableStream({ evaluate: () => body, onError: (cause) => cause }).pipe(
                Stream.ensuring(Effect.sync(() => abort.abort(streamClosed))),
              ),
              {
                contentType: "text/html; charset=utf-8",
                headers: { "cache-control": "private, no-store" },
              },
            ),
          ),
  );
};
