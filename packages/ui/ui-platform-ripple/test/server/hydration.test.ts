import type { PageModule } from "@efkit/ui-platform";
import { Module, UseLayer } from "@efkit/core";
import { Layout, Page, UseUi } from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Greeter } from "../fixtures/greeter";
import { HydrateLayout } from "../fixtures/hydration.tsrx";
import { HydratePage } from "../fixtures/hydration.tsrx";
import { serve } from "./serve";

/** The document the client proof hydrates; this test keeps it in step with the server render. */
const fixture = new URL("../fixtures/hydration/dashboard.html", import.meta.url);

@Layout(HydrateLayout, "/")
class HydrateLayoutModule {}

@Page(HydratePage, "/hydrate")
@UseLayer(Greeter, { hello: (name: string) => `Hi ${name}` })
class HydrateModule implements PageModule<number> {
  *load() {
    return 0;
  }
}

@Module()
@UseUi({ routes: [HydrateLayoutModule, HydrateModule] })
class AppModule {}

/** Ripple marks each render with random ids; the hydration markers' shape is what stays. */
function normalize(html: string): string {
  return html
    .replace(/"plan":"[0-9a-z]+",/g, "")
    .replace(/r:[0-9a-z]{8,}/g, "r:id")
    .replace(/__ripple_ta_[0-9a-z]+_/g, "__ripple_ta_id_");
}

describe("hydration document", () => {
  it("renders the page the client proof hydrates", async () => {
    const app = serve(AppModule, RippleUiPlatform.layer());
    let body = "";
    try {
      const response = await app.get("/hydrate");
      expect(response.status).toBe(200);
      body = response.body;
    } finally {
      await app.close();
    }
    if (process.env.EFKIT_UI_UPDATE_FIXTURE) {
      writeFileSync(fixture, body);
    }
    expect(normalize(body)).toBe(normalize(readFileSync(fixture, "utf8")));
  });
});
