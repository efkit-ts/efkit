import { createFileRoute } from "@tanstack/react-router";
import { createServerFn, useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { counter } from "../../../shared/data";

const increment = createServerFn({ method: "POST" }).handler(async () => {
  counter.value += 1;
  return counter.value;
});

export const Route = createFileRoute("/action")({
  loader: () => ({ count: counter.value }),
  component: ActionPage,
});

function ActionPage() {
  const { count: initial } = Route.useLoaderData();
  const [count, setCount] = useState(initial);
  const incrementFn = useServerFn(increment);
  return (
    <article className="page action-page">
      <h1>Action</h1>
      <p className="count" data-count={count}>
        {count}
      </p>
      <button
        className="increment"
        onClick={async () => {
          setCount(await incrementFn());
        }}
      >
        Increment
      </button>
    </article>
  );
}
