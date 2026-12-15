import type { UiPageModule } from "@efkit/ui-platform";
import { Module, UseLayer } from "@efkit/core";
import { uiRootId } from "@efkit/ui-platform";
import { Layout, Page, UseUi } from "@efkit/ui-platform";
import { mountUi } from "@efkit/ui-platform-ripple/client";
import { Layer } from "effect";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { hydrate } from "ripple";
import { afterEach, describe, expect, it } from "vitest";
import { Greeter } from "../fixtures/greeter";
import { HydrateLayout } from "../fixtures/hydration.tsrx";
import { HydratePage } from "../fixtures/hydration.tsrx";

/** The document `test/server/hydration.test.ts` keeps in step with the server render. */
const document_ = readFileSync(
  resolve(process.cwd(), "packages/ui/ui-platform-ripple/test/fixtures/hydration/dashboard.html"),
  "utf8",
);

@Layout(HydrateLayout, "/")
class HydrateLayoutModule {}

@Page(HydratePage, "/hydrate")
@UseLayer(Greeter, { hello: (name: string) => `Hi ${name}` })
class HydrateModule implements UiPageModule<number> {
  *load() {
    return 0;
  }
}

@Module()
@UseUi({ path: "/", routes: [HydrateLayoutModule, HydrateModule] })
class AppModule {}

/** Lets Ripple flush its effects. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("hydrating a server-rendered page", () => {
  it("adopts the server's markup, reuses its query result and takes over its events", async () => {
    document.open();
    document.write(document_);
    document.close();
    const rendered = {
      greeting: document.querySelector(".greeting"),
      button: document.querySelector<HTMLButtonElement>(".count"),
    };
    const unmount = await mountUi(
      AppModule,
      {
        target: document.getElementById(uiRootId)!,
        layer: Layer.succeed(Greeter, { hello: (name: string) => `Hi ${name}` }),
      },
      hydrate,
    );
    try {
      await settle();
      expect(document.querySelector(".greeting")).toBe(rendered.greeting);
      expect(document.querySelector(".count")).toBe(rendered.button);
      expect(rendered.greeting?.textContent).toBe("Hi world");
      rendered.button!.click();
      await settle();
      expect(rendered.button!.textContent).toBe("1");
    } finally {
      unmount();
    }
  });

  it("is optional: without server markup, the same page mounts into an empty root", async () => {
    document.head.innerHTML = /<head>([\s\S]*?)<\/head>/.exec(document_)![1]!;
    document.body.innerHTML = `<div id="${uiRootId}"></div>`;
    const unmount = await mountUi(AppModule, {
      target: document.getElementById(uiRootId)!,
      layer: Layer.succeed(Greeter, { hello: (name: string) => `Hi ${name}` }),
    });
    try {
      await settle();
      expect(document.querySelector(".greeting")?.textContent).toBe("Hi world");
      document.querySelector<HTMLButtonElement>(".count")!.click();
      await settle();
      expect(document.querySelector(".count")?.textContent).toBe("1");
    } finally {
      unmount();
    }
  });
});
