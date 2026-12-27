import type { PageProps } from "@efkit/ui-platform-react";
import { useDispatcher } from "@efkit/ui-platform-react";
import { useState } from "react";
import { Increment } from "../actions.js";

export function ActionPage({ data }: PageProps<number>) {
  const [count, setCount] = useState(data);
  const increment = useDispatcher(Increment);
  return (
    <article className="page action-page">
      <h1>Action</h1>
      <p className="count" data-count={count}>
        {count}
      </p>
      <button
        className="increment"
        onClick={async () => {
          setCount(await increment(new Increment({})));
        }}
      >
        Increment
      </button>
    </article>
  );
}
