import { createClientEnvironment, pageHeader, trackPage } from "@efkit/ui-platform-ripple/client";
import { parse, stringify } from "devalue";
import { Layer } from "effect";
import { mount } from "ripple";
import { afterEach, describe, expect, it } from "vitest";
import { within } from "../../src/services/within.js";
import { actionHash } from "../../src/vite/action-hash.js";
import { Cancelled, Describe, Press } from "../fixtures/server-action.tsrx";

/** The root-relative path the plugin hashes the fixture's server functions under. */
const entry = "/packages/ui/ui-platform-ripple/test/fixtures/server-action.tsrx";

const original = globalThis.fetch;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** The URL of what fetch was asked for; a browser resolves a relative one against the page. */
const urlOf = (input: string | URL | Request): string =>
  typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

let unmount: (() => void) | undefined;
afterEach(() => {
  globalThis.fetch = original;
  unmount?.();
  unmount = undefined;
  document.body.innerHTML = "";
});

describe("a server function in the browser", () => {
  it("useDispatcher requests the server function by its hash, tagged with the page the browser is on, and answers what the server returned", async () => {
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
    const restore = trackPage();
    const environment = await createClientEnvironment(Layer.empty);
    const answers: unknown[] = [];
    try {
      globalThis.history.replaceState(null, "", "/counter");
      const target = document.body.appendChild(document.createElement("div"));
      unmount = mount(within(Press, environment) as never, {
        target,
        props: { onDone: (value: unknown) => answers.push(value) },
      });
      await settle();
      target.querySelector<HTMLButtonElement>(".press")!.click();
      await settle();
    } finally {
      restore();
      await environment.dispose();
    }
    expect(answers).toEqual([7]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`/_$_efkit_ui_$_/actions/${actionHash(entry, "__efkitInline0")}`);
    expect(calls[0]!.headers.get(pageHeader)).toBe("/counter");
    expect(calls[0]!.init?.method).toBe("POST");
    const body = calls[0]!.init?.body;
    expect(parse(typeof body === "string" ? body : "")).toEqual([
      { _tag: "counter.bump", delta: 2 },
    ]);
  });

  it("passes the call's signal to the request", async () => {
    const seen: (AbortSignal | null | undefined)[] = [];
    globalThis.fetch = (async (_input, init) => {
      seen.push(init?.signal);
      throw new DOMException("aborted", "AbortError");
    }) as typeof fetch;
    const restore = trackPage();
    const environment = await createClientEnvironment(Layer.empty);
    const failures: unknown[] = [];
    try {
      const target = document.body.appendChild(document.createElement("div"));
      unmount = mount(within(Cancelled, environment) as never, {
        target,
        props: { onDone: (error: unknown) => failures.push(error) },
      });
      await settle();
      target.querySelector<HTMLButtonElement>(".press")!.click();
      await settle();
    } finally {
      restore();
      await environment.dispose();
    }
    expect(failures).toHaveLength(1);
    expect(seen.map((signal) => signal?.aborted)).toEqual([true]);
  });

  it("useServerAction requests the component's own function with its arguments", async () => {
    const calls: { url: string; body: unknown }[] = [];
    globalThis.fetch = (async (input, init) => {
      calls.push({
        url: new URL(urlOf(input), "http://localhost").pathname,
        body: parse(typeof init?.body === "string" ? init.body : ""),
      });
      return new Response(stringify({ value: "counter is 100!" }));
    }) as typeof fetch;
    const restore = trackPage();
    const environment = await createClientEnvironment(Layer.empty);
    const answers: unknown[] = [];
    try {
      const target = document.body.appendChild(document.createElement("div"));
      unmount = mount(within(Describe, environment) as never, {
        target,
        props: { onDone: (value: unknown) => answers.push(value) },
      });
      await settle();
      target.querySelector<HTMLButtonElement>(".press")!.click();
      await settle();
    } finally {
      restore();
      await environment.dispose();
    }
    expect(answers).toEqual(["counter is 100!"]);
    expect(calls).toEqual([
      {
        url: `/_$_efkit_ui_$_/actions/${actionHash(entry, "__efkitInline2")}`,
        body: ["!"],
      },
    ]);
  });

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
