import { serviceKey } from "@efkit/core";
import { useDispatcher, useServerAction } from "@efkit/ui-platform-react/hydration";
import { Bump } from "./bump.action";
import { CounterService } from "./counter-service";

/** One call of `useDispatcher`: in the browser the plugin compiles it into a request. */
export function Press({ onDone }: { readonly onDone: (value: unknown) => void }) {
  const bump = useDispatcher(Bump);
  return (
    <button
      className="press"
      onClick={() => void bump(new Bump({ delta: 2 })).then(onDone, onDone)}
    >
      press
    </button>
  );
}

export function Cancelled({ onDone }: { readonly onDone: (value: unknown) => void }) {
  const bump = useDispatcher(Bump);
  const controller = new AbortController();
  return (
    <button
      className="press"
      onClick={() => {
        controller.abort();
        void bump(new Bump({ delta: 2 }), { signal: controller.signal }).catch(onDone);
      }}
    >
      press
    </button>
  );
}

/** A server function of the component's own: its body, and what only it imports, stay on the server. */
export function Describe({ onDone }: { readonly onDone: (value: unknown) => void }) {
  const describe = useServerAction(function* (suffix) {
    "use server";
    const counter = yield* serviceKey(CounterService);
    return counter.describe() + suffix;
  });
  return (
    <button className="press" onClick={() => void describe("!").then(onDone, onDone)}>
      describe
    </button>
  );
}
