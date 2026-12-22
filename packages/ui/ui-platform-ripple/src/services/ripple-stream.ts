import type { UiStream, UiStreamTemplate, UiView } from "@efkit/ui-platform";
import { createStream, render } from "ripple/server";
import { rippleRoot } from "./ripple-root.js";

/**
 * Renders the view as a stream: the shell is written at once, a `@try` block still waiting
 * follows as it settles. A component that throws while the shell is built reports it here, before
 * any byte was sent, so the platform can still answer with its error page.
 */
export function rippleStream(
  view: UiView,
  template: UiStreamTemplate,
  signal: AbortSignal,
): Promise<UiStream> {
  const { stream, sink } = createStream();
  let error: unknown;
  const stop = new AbortController();
  signal.addEventListener("abort", () => stop.abort(signal.reason), { once: true });
  const rendering = render(rippleRoot(view), {
    stream: sink,
    streamTemplate: template,
    signal: stop.signal,
    rootBoundary: {
      catch: ({ error: failure }) => {
        error = failure;
      },
    },
  });
  // A render that fails after the shell went out can only end the stream with that error.
  rendering.catch((reason) => sink.error(reason));
  if (error === undefined) {
    return Promise.resolve({ body: stream });
  }
  // Aborting ends the render and errors the stream, which nothing reads.
  stop.abort(error);
  return Promise.resolve({ body: stream, error });
}
