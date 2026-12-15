import { trackUiPage, uiPageHeader } from "@efkit/ui-platform-ripple/client";
import { parse, stringify } from "devalue";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { press } from "../fixtures/actions.tsrx";

/** The root-relative path Ripple's compiler hashes the fixture's server functions under. */
const entry = "/packages/ui/ui-platform-ripple/test/fixtures/actions.tsrx";

const original = globalThis.fetch;

/** The URL of what fetch was asked for; a browser resolves a relative one against the page. */
const urlOf = (input: string | URL | Request): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
afterEach(() => {
  globalThis.fetch = original;
});

describe("a Ripple server function in the browser", () => {
  it("posts to the hash Ripple's compiler gives it, tagged with the page the browser is on", async () => {
    const calls: { url: string; init?: RequestInit; headers: Headers }[] = [];
    globalThis.fetch = (async (input, init) => {
      // A browser resolves the relative path; Node's Request needs the origin.
      const request = new Request(new URL(urlOf(input), "http://localhost"), init);
      calls.push({
        url: new URL(request.url).pathname,
        ...(init ? { init } : {}),
        headers: request.headers,
      });
      return new Response(stringify({ value: 7 }), {
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const restore = trackUiPage();
    try {
      const history = globalThis.history;
      history.replaceState(null, "", "/counter");
      const value = await press(1);
      expect(value).toBe(7);
    } finally {
      restore();
    }
    const hash = createHash("sha256").update(`${entry}#bump`).digest("hex").slice(0, 8);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`/_$_efkit_ui_$_/actions/${hash}`);
    expect(calls[0]!.headers.get(uiPageHeader)).toBe("/counter");
    expect(calls[0]!.init?.method).toBe("POST");
    const body = calls[0]!.init?.body;
    expect(parse(typeof body === "string" ? body : "")).toEqual([1]);
  });

  it("leaves other requests alone", () => {
    const seen: string[] = [];
    globalThis.fetch = (async (input) => {
      seen.push(urlOf(input));
      return new Response("");
    }) as typeof fetch;
    const restore = trackUiPage();
    try {
      void globalThis.fetch("/api/users");
    } finally {
      restore();
    }
    expect(seen).toEqual(["/api/users"]);
  });
});
