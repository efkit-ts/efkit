import { ServerAction } from "@efkit/ui-platform";
import { useServerAction } from "@efkit/ui-platform-ripple";
import { trackPage, pageHeader } from "@efkit/ui-platform-ripple/client";
import { Schema } from "effect";
import { afterEach, describe, expect, it } from "vitest";

const original = globalThis.fetch;

/** The URL of what fetch was asked for; a browser resolves a relative one against the page. */
const urlOf = (input: string | URL | Request): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
afterEach(() => {
  globalThis.fetch = original;
});

describe("trackPage", () => {
  it("leaves other requests alone", () => {
    const seen: string[] = [];
    globalThis.fetch = (async (input) => {
      seen.push(urlOf(input));
      return new Response("");
    }) as typeof fetch;
    const restore = trackPage();
    try {
      void globalThis.fetch("/api/users");
    } finally {
      restore();
    }
    expect(seen).toEqual(["/api/users"]);
  });
});

const Find = ServerAction.make("users.find", {
  input: Schema.Struct({ id: Schema.String }),
  output: Schema.Struct({ name: Schema.String, joined: Schema.DateFromString }),
});

describe("useServerAction in the browser", () => {
  it("posts the input as JSON to the action's route, tagged with the page, and decodes the answer", async () => {
    const calls: { url: string; headers: Headers; body: unknown }[] = [];
    globalThis.fetch = (async (input, init) => {
      const request = new Request(new URL(urlOf(input), "http://localhost"), init);
      calls.push({
        url: new URL(request.url).pathname,
        headers: request.headers,
        body: JSON.parse(await request.text()),
      });
      return Response.json({ name: "Ada", joined: "2020-01-02T00:00:00.000Z" });
    }) as typeof fetch;
    const restore = trackPage();
    try {
      globalThis.history.replaceState(null, "", "/users/1");
      const found = await useServerAction(Find)({ id: "1" });
      expect(found).toEqual({ name: "Ada", joined: new Date("2020-01-02T00:00:00.000Z") });
    } finally {
      restore();
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("/_$_efkit_ui_$_/call/users.find");
    expect(calls[0]!.headers.get(pageHeader)).toBe("/users/1");
    expect(calls[0]!.body).toEqual({ id: "1" });
  });

  it("rejects with the status of a failed call", async () => {
    globalThis.fetch = (async () => new Response("", { status: 500 })) as typeof fetch;
    await expect(useServerAction(Find)({ id: "1" })).rejects.toThrow("status 500");
  });
});
