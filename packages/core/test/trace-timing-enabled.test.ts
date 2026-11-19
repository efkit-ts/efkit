import { afterEach, describe, expect, it, vi } from "vitest";
import { traceTimingEnabled } from "../src/configuration/trace-timing-enabled.js";

describe("timing trace environment opt-in", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(["1", "true"])("enables timing for %s", (value) => {
    vi.stubEnv("EFFEX_TRACE_TIMING", value);
    expect(traceTimingEnabled()).toBe(true);
  });

  it.each([undefined, "", "0", "false"])("disables timing for %s", (value) => {
    vi.stubEnv("EFFEX_TRACE_TIMING", value);
    expect(traceTimingEnabled()).toBe(false);
  });

  it("stays disabled in a host without a process environment", () => {
    vi.stubGlobal("process", undefined);
    expect(traceTimingEnabled()).toBe(false);
  });

  it("rejects malformed configuration instead of silently enabling or disabling diagnostics", () => {
    vi.stubEnv("EFFEX_TRACE_TIMING", "yes");
    expect(traceTimingEnabled).toThrow("EFFEX_TRACE_TIMING must be");
  });
});
