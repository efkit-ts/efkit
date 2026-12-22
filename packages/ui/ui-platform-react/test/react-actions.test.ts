import { createClientEnvironment } from "@efkit/ui-platform/hydration";
import { actionHash } from "@efkit/vite";
import { parse, stringify } from "devalue";
import { Layer } from "effect";
import { expect, it } from "vitest";
import { reactActions } from "../src/services/react-actions.js";

it("hashes a function as the compile step does, which is the id the browser calls", async () => {
  const id = "ad4c4549";
  expect(actionHash("/src/counter.tsx", "__efkitInline3")).toBe(id);
  const call = reactActions({ "/src/counter.tsx": { __efkitInline3: (() => 3) as never } });
  const environment = await createClientEnvironment(Layer.empty);
  try {
    const request = new Request("http://localhost/nowhere", {
      method: "POST",
      body: stringify([]),
    });
    const response = await call(id, request, environment);
    expect(response.status).toBe(200);
    expect(parse(await response.text())).toBe(3);
  } finally {
    await environment.dispose();
  }
});
