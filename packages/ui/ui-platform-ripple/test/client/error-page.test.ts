import { Module } from "@efkit/core";
import { ErrorPage, Layout, Page, UseUi, uiPayloadId, uiRootId } from "@efkit/ui-platform";
import { mountUi } from "@efkit/ui-platform-ripple/client";
import { Layer } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { ErrorFixture, HydrateLayout, HydratePage } from "../fixtures/hydration.tsrx";

@Layout(HydrateLayout, "/")
class ErrorLayoutModule {}

@Page(HydratePage, "/hydrate")
class ErrorHostPage {}

@Module()
@UseUi({ path: "/", routes: [ErrorLayoutModule, ErrorHostPage] })
@ErrorPage(ErrorFixture, "5xx")
@ErrorPage(ErrorFixture, 404)
class AppModule {}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** The document the server writes for an error page: the payload, and the root. */
function document_(payload: Record<string, unknown>) {
  document.body.innerHTML = `<script id="${uiPayloadId}" type="application/json">${JSON.stringify({
    params: {},
    data: undefined,
    context: { url: "http://localhost/missing", query: {} },
    slots: {},
    ...payload,
  })}</script><div id="${uiRootId}"></div>`;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("an error page in the browser", () => {
  it("shows the declaration the server named inside the layouts it loaded", async () => {
    // The 404 page is the second declaration written, so the first by source order is "5xx".
    document_({ path: "/missing", parents: [null], error: { status: 404, page: 1 } });
    const unmount = await mountUi(AppModule, {
      target: document.getElementById(uiRootId)!,
      layer: Layer.empty,
    });
    try {
      await settle();
      expect(document.querySelector(".hydrate .error-page")?.textContent).toBe("Error 404");
    } finally {
      unmount();
    }
  });

  it("shows it alone when the server could not load a layout", async () => {
    document_({ path: "/missing", parents: [], error: { status: 500, page: 0 } });
    const unmount = await mountUi(AppModule, {
      target: document.getElementById(uiRootId)!,
      layer: Layer.empty,
    });
    try {
      await settle();
      expect(document.querySelector(".error-page")?.textContent).toBe("Error 500");
      expect(document.querySelector(".hydrate")).toBeNull();
    } finally {
      unmount();
    }
  });

  it("refuses a declaration the browser does not have", async () => {
    document_({ path: "/missing", parents: [], error: { status: 500, page: 7 } });
    await expect(
      mountUi(AppModule, { target: document.getElementById(uiRootId)!, layer: Layer.empty }),
    ).rejects.toThrow("no error page 7");
  });
});
