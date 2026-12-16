import type { UiPageModule } from "@efkit/ui-platform";
import { Module, UseLayer } from "@efkit/core";
import { Layout, Page, UseUi, uiRootId } from "@efkit/ui-platform";
import { RippleBrowser } from "@efkit/ui-platform-ripple/client";
import { Cause, Effect, Exit, Fiber, Layer } from "effect";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Greeter } from "../fixtures/greeter";
import { HydrateLayout } from "../fixtures/hydration.tsrx";
import { HydratePage } from "../fixtures/hydration.tsrx";

const document_ = readFileSync(
  resolve(process.cwd(), "packages/ui/ui-platform-ripple/test/fixtures/hydration/dashboard.html"),
  "utf8",
);

@Layout(HydrateLayout, "/")
class BrowserLayoutModule {}

@Page(HydratePage, "/hydrate")
@UseLayer(Greeter, { hello: (name: string) => `Hi ${name}` })
class BrowserPageModule implements UiPageModule<number> {
  *load() {
    return 0;
  }
}

@Module()
@UseUi({ path: "/", routes: [BrowserLayoutModule, BrowserPageModule] })
class AppModule {}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("the browser host", () => {
  it("hydrates the page into the UI's root, and releases it when interrupted", async () => {
    document.open();
    document.write(document_);
    document.close();
    const button = document.querySelector<HTMLButtonElement>(".count")!;
    const fiber = Effect.runFork(
      RippleBrowser.mount(AppModule).pipe(
        Effect.provide(
          RippleBrowser.layer({
            services: Layer.succeed(Greeter, { hello: (name: string) => `Hi ${name}` }),
          }),
        ),
      ),
    );
    await settle();
    button.click();
    await settle();
    expect(button.textContent).toBe("1");
    expect(document.querySelector(".count")).toBe(button);
    const exit = await Effect.runPromise(
      Fiber.interrupt(fiber).pipe(Effect.flatMap(() => Fiber.await(fiber))),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    // The page no longer answers: the host unmounted it.
    button.click();
    await settle();
    expect(button.textContent).toBe("1");
  });

  it("keeps the browser's Layer resources until the page is released", async () => {
    document.open();
    document.write(document_);
    document.close();
    const events: string[] = [];
    const services = Layer.merge(
      Layer.succeed(Greeter, { hello: (name: string) => `Hi ${name}` }),
      Layer.effectDiscard(
        Effect.acquireRelease(
          Effect.sync(() => events.push("acquire")),
          () => Effect.sync(() => events.push("release")),
        ),
      ),
    );
    const fiber = Effect.runFork(
      RippleBrowser.mount(AppModule).pipe(Effect.provide(RippleBrowser.layer({ services }))),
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
      Effect.void.pipe(Effect.provide(RippleBrowser.layer())),
    );
    expect(Exit.isFailure(exit) && Cause.pretty(exit.cause)).toContain(`#${uiRootId}`);
  });
});
