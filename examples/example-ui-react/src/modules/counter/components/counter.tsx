import type { PageProps } from "@efkit/ui-platform-react";
import { useDispatcher } from "@efkit/ui-platform-react/hydration";
import { useState } from "react";
import { Bump } from "../actions/bump.actions";

/** The count lives in a service on the server; each click is a server action, answered with the new count. */
export function Counter({ data }: PageProps<number>) {
  const [count, setCount] = useState(data);
  const bump = useDispatcher(Bump);
  return (
    <section className="counter">
      <h2>Server counter</h2>
      <p>The count lives in a service on the server; each click is a server action.</p>
      <div className="counter-actions">
        <button
          className="count"
          onClick={async () => {
            setCount(await bump(new Bump({ delta: 1 })));
          }}
        >
          {count}
        </button>
        <button
          className="double"
          onClick={async () => {
            setCount(await bump(new Bump({ delta: count })));
          }}
        >
          Double
        </button>
      </div>
    </section>
  );
}
