import { describe, expect, it } from "vitest";
import { trackPage } from "../../src/client/track-ui-page.js";

describe("trackPage", () => {
  it("holds an action's answer until the page has been shown again, when the action asked for it", async () => {
    const events: string[] = [];
    const answer = (refresh: boolean) =>
      new Response("ok", { headers: refresh ? { "x-efkit-refresh": "1" } : {} });
    const fetcher = (async (input: string) => {
      events.push(`fetch ${input.includes("touch") ? "touch" : "other"}`);
      return answer(input.includes("touch"));
    }) as typeof fetch;
    const original = globalThis.fetch;
    const restore = trackPage(fetcher, async () => {
      events.push("refresh start");
      await new Promise((resolve) => setTimeout(resolve, 10));
      events.push("refresh end");
    });
    try {
      await globalThis.fetch("/_$_efkit_ui_$_/call/touch");
      events.push("settled");
      await globalThis.fetch("/_$_efkit_ui_$_/call/other");
      events.push("settled again");
    } finally {
      restore();
      globalThis.fetch = original;
    }
    expect(events).toEqual([
      "fetch touch",
      "refresh start",
      "refresh end",
      "settled",
      "fetch other",
      "settled again",
    ]);
  });
});
