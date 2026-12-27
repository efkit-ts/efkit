"use client";

import { useState } from "react";

export function LayoutCounter() {
  const [count, setCount] = useState(0);
  return (
    <button className="layout-count" onClick={() => setCount((n) => n + 1)}>
      {`Layout: ${count}`}
    </button>
  );
}
