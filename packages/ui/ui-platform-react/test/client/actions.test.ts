import { createClientEnvironment, pageHeader, rpc } from "@efkit/ui-platform-react/hydration";
import { actionHash } from "@efkit/vite";
import { parse, stringify } from "devalue";
import { Layer } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { pageRefresh } from "../../src/client/page-refresh.js";
import { Cancelled, Describe, Press } from "../fixtures/server-action.tsx";
import { mount, settle, target } from "./support";

/** The root-relative path the plugin hashes the fixture's server functions under. */
const entry = "/packages/ui/ui-platform-react/test/fixtures/server-action.tsx";

const original = globalThis.fetch;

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
  it("useDispatcher posts the encoded action to the function's id, tagged with the page, and answers what the server returned", async () => {
    const calls: { url: string; init: RequestInit | undefined; headers: Headers }[] = [];
    globalThis.fetch = (async (input, init) => {
      // A browser resolves the relative path; Node's Request needs the origin.
      const request = new Request(new URL(urlOf(input), "http://localhost"), init);
      calls.push({ url: new URL(request.url).pathname, init, headers: request.headers });
      return new Response(stringify(7), { headers: { "content-type": "text/plain" } });
    }) as typeof fetch;
    const environment = await createClientEnvironment(Layer.empty);
    const answers: unknown[] = [];
    try {
      globalThis.history.replaceState(null, "", "/counter");
      const element = target();
      unmount = mount(Press, environment, element, {
        onDone: (value: unknown) => answers.push(value),
      });
      await settle();
      element.querySelector<HTMLButtonElement>(".press")!.click();
      await settle();
    } finally {
      await environment.dispose();
    }
    expect(answers).toEqual([7]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`/_$_efkit_ui_$_/actions/${actionHash(entry, "__efkitInline0")}`);
    expect(calls[0]!.headers.get(pageHeader)).toBe("/counter");
    expect(calls[0]!.init?.method).toBe("POST");
    expect(parse(typeof calls[0]!.init?.body === "string" ? calls[0]!.init.body : "")).toEqual([
      { _tag: "counter.bump", delta: 2 },
    ]);
  });

  it("passes the call's signal to the request", async () => {
    const seen: (AbortSignal | null | undefined)[] = [];
    globalThis.fetch = (async (_input, init) => {
      seen.push(init?.signal);
      throw new DOMException("aborted", "AbortError");
    }) as typeof fetch;
    const environment = await createClientEnvironment(Layer.empty);
    const failures: unknown[] = [];
    try {
      const element = target();
      unmount = mount(Cancelled, environment, element, {
        onDone: (error: unknown) => failures.push(error),
      });
      await settle();
      element.querySelector<HTMLButtonElement>(".press")!.click();
      await settle();
    } finally {
      await environment.dispose();
    }
    expect(failures).toHaveLength(1);
    expect(seen.map((signal) => signal?.aborted)).toEqual([true]);
  });

  it("useServerAction posts the component's own function with its arguments", async () => {
    const calls: { url: string; body: unknown }[] = [];
    globalThis.fetch = (async (input, init) => {
      calls.push({
        url: new URL(urlOf(input), "http://localhost").pathname,
        body: parse(typeof init?.body === "string" ? init.body : ""),
      });
      return new Response(stringify("counter is 100!"));
    }) as typeof fetch;
    const environment = await createClientEnvironment(Layer.empty);
    const answers: unknown[] = [];
    try {
      const element = target();
      unmount = mount(Describe, environment, element, {
        onDone: (value: unknown) => answers.push(value),
      });
      await settle();
      element.querySelector<HTMLButtonElement>(".press")!.click();
      await settle();
    } finally {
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
});

describe("the wire", () => {
  it("keeps Date and Set of an answer as they were", async () => {
    globalThis.fetch = (async () =>
      new Response(stringify({ when: new Date(0), tags: new Set(["a"]) }))) as typeof fetch;
    expect(await rpc("id", [])).toEqual({ when: new Date(0), tags: new Set(["a"]) });
  });

  it("rejects with the server's message, or with the status when it sent none", async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "No user 9" }), { status: 500 })) as typeof fetch;
    await expect(rpc("id", [])).rejects.toThrow("No user 9");
    globalThis.fetch = (async () => new Response(null, { status: 404 })) as typeof fetch;
    await expect(rpc("id", [])).rejects.toThrow("Server function call failed with status 404");
  });

  it("reads a Stream as an AsyncIterable, and ends the request when the reader stops", async () => {
    const encoder = new TextEncoder();
    let source: ReadableStreamDefaultController<Uint8Array>;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        source = controller;
        controller.enqueue(encoder.encode(`${stringify(0)}\n${stringify(1)}\n`));
      },
      cancel() {
        cancelled = true;
      },
    });
    globalThis.fetch = (async () =>
      new Response(body, { headers: { "content-type": "application/x-ndjson" } })) as typeof fetch;
    const ticks = await rpc<AsyncIterable<number>>("id", []);
    const reader = ticks[Symbol.asyncIterator]();
    expect(await reader.next()).toEqual({ done: false, value: 0 });
    expect(await reader.next()).toEqual({ done: false, value: 1 });
    source!.enqueue(encoder.encode(`${stringify(41)}\n`));
    expect(await reader.next()).toEqual({ done: false, value: 41 });
    expect(cancelled).toBe(false);
    await reader.return?.();
    expect(cancelled).toBe(true);
  });

  it("ends a Stream the call's signal aborts", async () => {
    const encoder = new TextEncoder();
    let source: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        source = controller;
        controller.enqueue(encoder.encode(`${stringify(0)}\n`));
      },
    });
    let request: RequestInit | undefined;
    globalThis.fetch = ((_input: unknown, init?: RequestInit) => {
      request = init;
      // As fetch does: an aborted request errors the body it was streaming.
      init?.signal?.addEventListener(
        "abort",
        () => source.error(new DOMException("The user aborted a request.", "AbortError")),
        { once: true },
      );
      return Promise.resolve(
        new Response(body, { headers: { "content-type": "application/x-ndjson" } }),
      );
    }) as typeof fetch;
    const abort = new AbortController();
    const ticks = await rpc<AsyncIterable<number>>("id", [], { signal: abort.signal });
    const reader = ticks[Symbol.asyncIterator]();
    expect((await reader.next()).value).toBe(0);
    expect(request?.signal).toBe(abort.signal);
    abort.abort();
    await expect(reader.next()).rejects.toMatchObject({ name: "AbortError" });
  });

  it("holds the answer until the page is shown again when the action asked for a refresh", async () => {
    const events: string[] = [];
    globalThis.fetch = (async () => {
      events.push("asked");
      return new Response(stringify("done"), { headers: { "x-efkit-refresh": "1" } });
    }) as typeof fetch;
    const forget = pageRefresh.track(async () => {
      events.push("refresh");
      await new Promise((resolve) => setTimeout(resolve, 10));
      events.push("shown");
    });
    try {
      expect(await rpc("id", [])).toBe("done");
    } finally {
      forget();
    }
    expect(events).toEqual(["asked", "refresh", "shown"]);
  });
});
