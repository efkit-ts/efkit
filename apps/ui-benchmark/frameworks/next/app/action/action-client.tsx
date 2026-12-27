"use client";

import { useState } from "react";
import { increment } from "./actions";

export function ActionClient({ initial }: { readonly initial: number }) {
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
