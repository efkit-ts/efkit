import type { PageHandler } from "@efkit/ui-platform";
import { Module } from "@efkit/core";
import { Layout, Page, UseUi, rootId } from "@efkit/ui-platform";
import { ReactBrowser } from "@efkit/ui-platform-react/hydration";
import { Cause, Effect, Exit, Fiber, Layer } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { Shell } from "../fixtures/navigation.tsx";
import { PageA, renders } from "../fixtures/navigation.tsx";
import { page, pageDocument, payloadOf, settle, write } from "./support";

@Layout(Shell, { path: "/" })
class BrowserLayoutHandler {}

@Page(PageA, "/a")
class BrowserPageHandler implements PageHandler<number> {
  *handle() {
    return 0;
  }
}

@Module()
@UseUi("/", { routes: [BrowserLayoutHandler, BrowserPageHandler] })
class AppModule {}

afterEach(() => {
  document.documentElement.removeAttribute("lang");
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("the browser host", () => {
  it("hydrates the page into the UI's root, and releases it when interrupted", async () => {
    history.replaceState(null, "", "/a");
    write(await pageDocument(AppModule, payloadOf("/a")));
    const count = document.querySelector<HTMLButtonElement>(".count")!;
    const fiber = Effect.runFork(
      ReactBrowser.mount(AppModule).pipe(Effect.provide(ReactBrowser.layer())),
    );
    await settle();
    count.click();
    await settle();
    expect(count.textContent).toBe("1");
    expect(document.querySelector(".count")).toBe(count);
    const exit = await Effect.runPromise(
      Fiber.interrupt(fiber).pipe(Effect.flatMap(() => Fiber.await(fiber))),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    // The page no longer answers: the host unmounted it.
    count.click();
    await settle();
    expect(count.textContent).toBe("1");
  });

  it("hydrates the document's language without a mismatch", async () => {
    history.replaceState(null, "", "/a");
    write(await pageDocument(AppModule, payloadOf("/a")));
    document.documentElement.setAttribute("lang", "en");
    const errors: unknown[][] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    const fiber = Effect.runFork(
      ReactBrowser.mount(AppModule).pipe(Effect.provide(ReactBrowser.layer())),
    );
    try {
      await settle();
      expect(document.documentElement.getAttribute("lang")).toBe("en");
      expect(errors.filter((args) => /hydrat|match/i.test(String(args[0])))).toEqual([]);
    } finally {
      console.error = original;
      await Effect.runPromise(Fiber.interrupt(fiber));
    }
  });

  it("keeps the browser's Layer resources until the page is released", async () => {
    history.replaceState(null, "", "/a");
    write(await pageDocument(AppModule, payloadOf("/a")));
    const events: string[] = [];
    const services = Layer.effectDiscard(
      Effect.acquireRelease(
        Effect.sync(() => events.push("acquire")),
        () => Effect.sync(() => events.push("release")),
      ),
    );
    const fiber = Effect.runFork(
      ReactBrowser.mount(AppModule).pipe(Effect.provide(ReactBrowser.layer({ services }))),
    );
    await settle();
    expect(events).toEqual(["acquire"]);
    await Effect.runPromise(Fiber.interrupt(fiber));
    await settle();
    expect(events).toEqual(["acquire", "release"]);
  });

  it("refuses a page with no root element to hydrate", async () => {
    document.body.innerHTML = "<p>no root</p>";
    const exit = await Effect.runPromiseExit(
      Effect.void.pipe(Effect.provide(ReactBrowser.layer())),
    );
    expect(Exit.isFailure(exit) && Cause.pretty(exit.cause)).toContain(`#${rootId}`);
  });

  it("mounts into the element it is given", async () => {
    history.replaceState(null, "", "/a");
    write(await pageDocument(AppModule, payloadOf("/a")));
    const fiber = Effect.runFork(
      ReactBrowser.mount(AppModule).pipe(Effect.provide(ReactBrowser.layer({ target: page() }))),
    );
    await settle();
    expect(renders.pageA).toBeGreaterThan(0);
    await Effect.runPromise(Fiber.interrupt(fiber));
  });
});
