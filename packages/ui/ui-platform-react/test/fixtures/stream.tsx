import { Stream } from "effect";
import { useEffect, useRef, useState } from "react";
import { useDispatcher } from "../../src/client/use-dispatcher.js";
import { useServerAction } from "../../src/client/use-server-action.js";
import { live } from "./live";
import { Ticks } from "./ticks.action";

type Visits = (
  input: Ticks,
  options?: { readonly signal?: AbortSignal },
) => Promise<AsyncIterable<number>>;

/**
 * Follows what the server answers from the moment it mounts, and stops reading when it unmounts:
 * a reader stops an `AsyncIterable` by returning it, which ends what the server still runs.
 */
function Following({ visits }: { readonly visits: Visits }) {
  const [value, setValue] = useState("pending");
  const follow = useRef(visits);
  follow.current = visits;
  useEffect(() => {
    const abort = new AbortController();
    let iterator: AsyncIterator<number> | undefined;
    const stopped = new Promise<"stopped">((resolve) =>
      abort.signal.addEventListener("abort", () => resolve("stopped"), { once: true }),
    );
    void (async () => {
      iterator = (await follow.current(new Ticks({}), { signal: abort.signal }))[
        Symbol.asyncIterator
      ]();
      for (;;) {
        const next = await Promise.race([iterator.next(), stopped]);
        if (next === "stopped" || next.done) {
          return;
        }
        setValue(`value ${next.value}`);
      }
    })().catch(() => setValue("error"));
    return () => {
      abort.abort();
      void iterator?.return?.();
    };
  }, []);
  return <p className="live">{value}</p>;
}

/** `useDispatcher` with the send the plugin would compile: the answer is an Effect `Stream`, as on the server. */
export function Dispatched() {
  const visits = useDispatcher(Ticks, () => live.changes());
  return <Following visits={visits} />;
}

/** `useServerAction` over the answer of the browser's request: an async iterable, which passes through. */
export function Requested() {
  const request = useServerAction(async () => Stream.toAsyncIterable(live.changes()));
  const visits = (_input: Ticks) => request();
  return <Following visits={visits} />;
}
