import { createModuleRuntime } from "@efkit/core";
import { Effect } from "effect";
import { expect, it } from "vitest";
import type { EventContext } from "../src/index.js";
import { EventBus } from "../src/index.js";

it("gives a chain of nested events one correlationid and each its cause", async () => {
  const bus = new EventBus(new Map(), createModuleRuntime().lifecycle);
  const seen: EventContext<unknown>[] = [];
  const leaf = bus.prepareEvent<EventContext<string>>(
    Symbol("Leaf"),
    {
      before: [],
      after: [],
      handler: {
        handle(context) {
          seen.push(context);
          return "leaf";
        },
      },
    },
    { source: "test" },
  );
  const middle = bus.prepareEvent<EventContext<string>>(
    Symbol("Middle"),
    {
      before: [],
      after: [],
      handler: {
        handle(context) {
          seen.push(context);
          return leaf((store) => ({ input: "leaf", store, result: undefined }));
        },
      },
    },
    { source: "test" },
  );
  const root = bus.prepareEvent<EventContext<string>>(
    Symbol("Root"),
    {
      before: [],
      after: [],
      handler: {
        handle(context) {
          seen.push(context);
          return middle((store) => ({ input: "middle", store, result: undefined }));
        },
      },
    },
    { source: "test" },
  );
  await Effect.runPromise(root((store) => ({ input: "root", store, result: undefined })));
  const [first, second, third] = seen.map(({ event }) => event);
  expect(first?.correlationid).toBe(first?.id);
  expect(first?.causationid).toBeUndefined();
  expect(second?.correlationid).toBe(first?.id);
  expect(second?.causationid).toBe(first?.id);
  expect(third?.correlationid).toBe(first?.id);
  expect(third?.causationid).toBe(second?.id);
  expect(new Set([first?.id, second?.id, third?.id]).size).toBe(3);
});
