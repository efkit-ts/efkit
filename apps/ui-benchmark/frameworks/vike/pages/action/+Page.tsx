import { useState } from "react";
import { useData } from "vike-react/useData";
import type { Data } from "./+data";

export function Page() {
  const { count: initial } = useData<Data>();
  const [count, setCount] = useState(initial);
  return (
    <article className="page action-page">
      <h1>Action</h1>
      <p className="count" data-count={count}>
        {count}
      </p>
      <button
        className="increment"
        onClick={async () => {
          const response = await fetch("/api/increment", { method: "POST" });
          const body = (await response.json()) as { count: number };
          setCount(body.count);
        }}
      >
        Increment
      </button>
    </article>
  );
}
