import { Stream } from "effect";
import { useState } from "react";
import { useDispatcher } from "../../src/client/use-dispatcher.js";
import { useServerAction } from "../../src/client/use-server-action.js";
import { useStream } from "../../src/client/use-stream.js";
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
  const { value, error } = useStream((signal) => visits(new Ticks({}), { signal }), {
    initial: "pending",
  });
  return (
    <p className="live">
      {error === undefined
        ? `value ${value}`
        : error instanceof Error
          ? error.message
          : "stream failed"}
    </p>
  );
}

/** `useDispatcher` with the send the plugin would compile: the answer is an Effect `Stream`, as on the server. */
export function Dispatched() {
  const visits = useDispatcher(Ticks, () => live.changes());
  return <Following visits={visits} />;
}

/** `useServerAction` over the answer of the browser's request: an async iterable, which passes through. */
export function Requested() {
  const request = useServerAction(() => Stream.toAsyncIterable(live.changes()));
  const visits = (_input: Ticks) => request();
  return <Following visits={visits} />;
}

export function Failed() {
  const { error } = useStream<number>(
    async () => {
      throw new Error("stream failed");
    },
    { initial: 0 },
  );
  return (
    <p className="live">
      {error === undefined
        ? "pending"
        : error instanceof Error
          ? `error: ${error.message}`
          : "error"}
    </p>
  );
}

export function Restartable() {
  const [generation, setGeneration] = useState(0);
  const { value } = useStream(() => Stream.toAsyncIterable(live.changes()), {
    initial: generation,
    deps: [generation],
  });
  return (
    <button className="live" onClick={() => setGeneration((current) => current + 1)}>
      {`generation ${generation}: value ${value}`}
    </button>
  );
}
