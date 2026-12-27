import type { Environment } from "@efkit/ui-platform-lit/environment";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { createStore } from "@efkit/ui/store";
import { Context } from "effect";
import { describe, expect, it, vi } from "vitest";
import { useService } from "../src/services/use-service.js";
import { useState } from "../src/services/use-state.js";
import { useStore } from "../src/services/use-store.js";

class Label extends Context.Service<Label, string>()("test/lit/Label") {}

describe("Lit UI hooks", () => {
  it("keeps component state and schedules the host when it changes", () => {
    const schedule = vi.fn();
    const host = hookRuntime.createHost("state", schedule, false);
    let setCount: ((next: number | ((previous: number) => number)) => void) | undefined;
    const first = hookRuntime.run(host, () => {
      const [count, set] = useState(0);
      setCount = set;
      return count;
    });
    expect(first).toBe(0);
    setCount?.(1);
    expect(schedule).toHaveBeenCalledOnce();
    expect(hookRuntime.run(host, () => useState(0)[0])).toBe(1);
  });

  it("reads a store and follows its changes through an effect", () => {
    const store = createStore(0);
    const schedule = vi.fn();
    const host = hookRuntime.createHost("store", schedule, false);
    expect(hookRuntime.run(host, () => useStore(store))).toBe(0);
    hookRuntime.commit(host);
    store.set(2);
    expect(schedule).toHaveBeenCalledOnce();
    expect(hookRuntime.run(host, () => useStore(store))).toBe(2);
    hookRuntime.cleanup(host);
  });

  it("resolves a service from the page environment", () => {
    const environment = {
      run: (work: () => unknown) => Promise.resolve(work()),
      resolve: (token: Context.Key<unknown, unknown>) => (token === Label ? "product" : undefined),
    } as unknown as Environment;
    const host = hookRuntime.createHost("service", () => {}, false);
    host.environment = environment;
    expect(hookRuntime.run(host, () => useService(Label))).toBe("product");
  });
});
