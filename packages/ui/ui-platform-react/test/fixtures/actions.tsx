import type { PageProps } from "@efkit/ui-platform-react";
import { serviceKey } from "@efkit/core";
import { useDispatcher, useServerAction } from "@efkit/ui-platform-react";
import { useState } from "react";
import { Bump } from "./bump.action";
import { CounterService } from "./counter-service";
import { Stats } from "./stats.action";
import { Touch } from "./touch.action";

/** Three calls of `useDispatcher` and one `useServerAction`, which the plugin compiles into server functions 0, 1, 2 and 3. */
export function CounterButton({ data }: PageProps<number>) {
  const [count, setCount] = useState(data);
  const bump = useDispatcher(Bump);
  const stats = useDispatcher(Stats);
  const touch = useDispatcher(Touch);
  const describe = useServerAction(function* (suffix) {
    "use server";
    const counter = yield* serviceKey(CounterService);
    return counter.describe() + suffix;
  });
  return (
    <>
      <button
        className="count"
        onClick={async () => {
          setCount(await bump(new Bump({ delta: 1 })));
        }}
      >
        {count}
      </button>
      <button className="stats" onClick={() => stats(new Stats({}))}>
        stats
      </button>
      <button className="touch" onClick={() => touch(new Touch({}))}>
        touch
      </button>
      <button className="describe" onClick={() => describe("!")}>
        describe
      </button>
    </>
  );
}
