// @vitest-environment jsdom
import { Duration, Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import type { EventContext, EventLifecycle } from "../src/index.js";
import { createBus, EventTimeoutError, On } from "../src/index.js";

const Lifecycle = { before: [], after: [] } as const satisfies EventLifecycle;
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("browser-compatible event bus", () => {
  it("runs in a DOM environment with the default ApplicationConfig", async () => {
    @On("browser:inspect")
    class Inspect {
      handle(context: EventContext) {
        return { id: context.event.id, type: context.event.type, source: context.event.source };
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Inspect] });
    const result = (await bus.dispatch("browser:inspect")) as {
      id: string;
      type: string;
      source: string;
    };
    expect(result.id).toMatch(uuidV4);
    expect(result.type).toBe("com.efkit.browser.inspect");
    expect(result.source).toBe("events");
    await bus.close();
  });

  it("falls back to SecureRandom when browser crypto.randomUUID is unavailable", async () => {
    const crypto = globalThis.crypto;
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
    try {
      @On("browser:fallback")
      class Fallback {
        handle(context: EventContext) {
          return context.event.id;
        }
      }
      const bus = createBus(Lifecycle, { handlers: [Fallback] });
      const first = await bus.dispatch("browser:fallback");
      const second = await bus.dispatch("browser:fallback");
      expect(first).toMatch(uuidV4);
      expect(second).toMatch(uuidV4);
      expect(first).not.toBe(second);
      await bus.close();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("applies a timeout budget in the browser environment", async () => {
    @On("browser:slow")
    class Slow {
      handle() {
        return Effect.sleep(Duration.millis(50)).pipe(Effect.as("done"));
      }
    }
    const bus = createBus(Lifecycle, { handlers: [Slow] });
    await expect(
      bus.dispatch("browser:slow", { timeout: Duration.millis(5) }),
    ).rejects.toBeInstanceOf(EventTimeoutError);
    await bus.close();
  });
});
