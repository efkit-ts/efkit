import { Module } from "@efkit/core";
import { ErrorPage, Layout, Page, UseUi } from "@efkit/ui-platform";
import { afterEach, describe, expect, it } from "vitest";
import { Shell } from "../fixtures/navigation.tsx";
import { PageA } from "../fixtures/navigation.tsx";
import { NotFound } from "../fixtures/views.tsx";
import { open, payloadOf, settle, text, write } from "./support";

@Layout(Shell, { path: "/" })
class ErrorLayoutHandler {}

@Page(PageA, "/a")
class ErrorHostPage {}

@Module()
@UseUi("/", { routes: [ErrorLayoutHandler, ErrorHostPage] })
@ErrorPage(NotFound, "5xx")
@ErrorPage(NotFound, 404)
class AppModule {}

afterEach(() => {
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("an error page in the browser", () => {
  it("shows the declaration the server named inside the layouts it loaded", async () => {
    // The 404 page is the second declaration written, so the first by source order is "5xx".
    const payload = payloadOf("/missing", 1, {
      path: "/missing",
      parents: [null],
      error: { status: 404, page: 1 },
      context: { url: "http://localhost/missing", query: {} },
    });
    const unmount = await open(AppModule, { payload });
    try {
      await settle();
      expect(text(".shell .error-page")).toContain("404: nothing here");
      expect(text(".shell .error-page")).toContain("/missing");
      // The shell wraps it: its own state is there.
      expect(document.querySelector(".shell .count")).not.toBeNull();
    } finally {
      unmount();
    }
  });

  it("shows it alone when the server could not load a layout", async () => {
    const payload = payloadOf("/missing", 0, {
      path: "/missing",
      parents: [],
      error: { status: 500, page: 0 },
      context: { url: "http://localhost/missing", query: {} },
    });
    const unmount = await open(AppModule, { payload });
    try {
      await settle();
      expect(text(".error-page")).toContain("500: nothing here");
      expect(document.querySelector(".shell")).toBeNull();
    } finally {
      unmount();
    }
  });

  it("refuses a declaration the browser does not have", async () => {
    history.replaceState(null, "", "/missing");
    write(
      `<!doctype html><script id="__efkit_ui__" type="application/json">${JSON.stringify(
        payloadOf("/missing", 0, { error: { status: 500, page: 7 } }),
      )}</script><body><div id="root"></div></body>`,
    );
    await expect(
      open(AppModule, { payload: payloadOf("/missing", 0, { error: { status: 500, page: 7 } }) }),
    ).rejects.toThrow("no error page 7");
  });
});
