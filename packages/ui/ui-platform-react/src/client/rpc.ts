import { actionsPath, pageHeader, refreshHeader } from "@efkit/ui-platform";
import { parse, stringify } from "devalue";
import { pageRefresh } from "./page-refresh.js";

/** What a call may be given. */
export interface RpcOptions {
  /** Aborts the request, which ends what the server still runs for the call. */
  readonly signal?: AbortSignal;
}

/** The message of a failed call: the server's, or the status when it sent none. */
async function failure(response: Response): Promise<string> {
  const status = `Server function call failed with status ${response.status}`;
  try {
    const { error } = JSON.parse(await response.text()) as { error?: unknown };
    return typeof error === "string" ? error : status;
  } catch {
    return status;
  }
}

/** Reads a streamed answer: each line is one element, and stopping the reader ends the request. */
async function* streamed<T>(response: Response): AsyncIterable<T> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) {
        return;
      }
      buffer += decoder.decode(next.value, { stream: true });
      for (let end = buffer.indexOf("\n"); end !== -1; end = buffer.indexOf("\n")) {
        yield parse(buffer.slice(0, end)) as T;
        buffer = buffer.slice(end + 1);
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/**
 * Calls a server function the build compiled out of a component: a same-origin `POST` to the
 * platform's action route, with the function's id in the path, its arguments as devalue in the
 * body, and the page the browser is on in a header, which is the module the function runs in.
 * One value comes back as it was written, with `Date`, `Set` and the like kept; a `Stream` the
 * handler returned comes back as an `AsyncIterable` of its elements, read as the server produces
 * them and ended when the reader stops. An action that asked for a refresh has its answer held
 * until the page is shown again.
 */
export async function rpc<T = unknown>(
  id: string,
  args: readonly unknown[],
  options: RpcOptions = {},
): Promise<T> {
  const response = await fetch(`${actionsPath}${id}`, {
    method: "POST",
    headers: { "content-type": "application/json", [pageHeader]: globalThis.location.pathname },
    body: stringify(args as never),
    credentials: "same-origin",
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (!response.ok) {
    throw new Error(await failure(response));
  }
  if (response.headers.has(refreshHeader)) {
    await pageRefresh.show();
  }
  return (
    (response.headers.get("content-type") ?? "").includes("application/x-ndjson")
      ? streamed(response)
      : parse(await response.text())
  ) as T;
}
