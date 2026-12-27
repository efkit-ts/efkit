"use client";

import { useState } from "react";

export function ActionClient({
  initial,
  increment,
}: {
  readonly initial: number;
  readonly increment: () => Promise<number>;
}) {
  const [count, setCount] = useState(initial);
  return (
    <>
      <p className="count" data-count={count}>
        {count}
      </p>
      <button
        className="increment"
        onClick={async () => {
          setCount(await increment());
        }}
      >
        Increment
      </button>
    </>
  );
}
