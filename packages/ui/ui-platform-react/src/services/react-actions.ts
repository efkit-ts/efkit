import type { ServerFunctions, UiPlatformContract } from "@efkit/ui-platform";
import { publicFailure, runAnswered } from "@efkit/ui-platform";
import { parse, stringify } from "devalue";
import { createHash } from "node:crypto";

type Call = NonNullable<UiPlatformContract["call"]>;

/**
 * The id a server function is called by: eight hex digits of its path and its name, as the
 * compile step of `@efkit/vite` hashes them into the browser's request.
 */
const functionId = (path: string, name: string) =>
  createHash("sha256").update(`${path}#${name}`).digest("hex").slice(0, 8);

/** A failure as the browser reads it: its public message, in the body the wire's errors carry. */
const failure = (error: Error) => JSON.stringify({ error: error.message });

const isAsyncIterable = (value: unknown): value is AsyncIterable<unknown> =>
  typeof (value as AsyncIterable<unknown> | undefined)?.[Symbol.asyncIterator] === "function";

/** Answers an `AsyncIterable` as NDJSON: each element on its own line, as it is produced, until the reader stops. */
function lines(source: AsyncIterable<unknown>, signal: AbortSignal): Response {
  const encoder = new TextEncoder();
  const iterator = source[Symbol.asyncIterator]();
  let ended = false;
  /** Stops the server's stream, and the work it still holds. */
  const stop = () => {
    ended = true;
    return iterator.return?.();
  };
  // The browser stopped reading, or the request aborted: the server's stream ends with it.
  signal.addEventListener("abort", () => void stop(), { once: true });
  if (signal.aborted) {
    void stop();
  }
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (ended) {
        controller.close();
        return;
      }
      try {
        const next = await iterator.next();
        if (ended) {
          controller.close();
        } else if (next.done) {
          ended = true;
          controller.close();
        } else {
          controller.enqueue(encoder.encode(`${stringify(next.value)}\n`));
        }
      } catch (error) {
        ended = true;
        // A stream an abort ended is over; any other failure is the response's.
        if (signal.aborted) {
          controller.close();
        } else {
          controller.error(error);
        }
      }
    },
    cancel() {
      void stop();
    },
  });
  return new Response(body, { headers: { "content-type": "application/x-ndjson" } });
}

/**
 * Serves the server functions of `useDispatcher` and `useServerAction`: each by the id the build
 * gave it, its arguments decoded from the body, run in the environment of the page the browser
 * named. A function that returns an Effect `Stream` is answered as a stream: each element is
 * written as it is produced, and the stream ends when the browser stops reading or the request
 * aborts. A call that names no page, or a function nobody declared, is not found. A failure
 * answers only the message and status `publicFailure` allows.
 */
export function reactActions(serverFunctions: ServerFunctions): Call {
  const functions = new Map<string, (...args: never[]) => unknown>();
  for (const [path, module] of Object.entries(serverFunctions)) {
    for (const [name, fn] of Object.entries(module)) {
      functions.set(functionId(path, name), fn);
    }
  }
  return async (id, request, environment) => {
    const fn = functions.get(id);
    if (!fn || !environment) {
      return new Response(null, { status: 404 });
    }
    try {
      const args = parse(await request.text()) as unknown[];
      const result = await runAnswered(environment, () => fn(...(args as never[])), request.signal);
      return isAsyncIterable(result)
        ? lines(result, request.signal)
        : new Response(stringify(result), { headers: { "content-type": "text/plain" } });
    } catch (error) {
      const answer = await publicFailure(environment, error);
      return new Response(failure(answer), {
        status: answer.status,
        headers: { "content-type": "application/json" },
      });
    }
  };
}
