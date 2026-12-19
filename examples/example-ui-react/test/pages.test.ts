import { ReactUiPlatform } from "@efkit/ui-platform-react";
import { afterEach, describe, expect, it } from "vitest";
import type { Serving } from "./server.test-helper.js";
import { AppModule } from "../src/app.js";
import { serve } from "./server.test-helper.js";

let app: Serving | undefined;
const page = (path: string) => {
  app ??= serve(AppModule, ReactUiPlatform.layer());
  return app.get(path);
};

/** The visible text of a page: markup, styles, scripts and hydration markers removed. */
const text = (html: string) =>
  html
    .slice(html.indexOf("<body>"))
    .replace(/<(style|script)[^>]*>.*?<\/\1>/gs, "")
    .replace(/<!--.*?-->/gs, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("the UI example on React", () => {
  it("wraps the home page in the app shell and the exact hero, and no other page in the hero", async () => {
    const home = await page("/");
    expect(home.status).toBe(200);
    expect(text(home.body)).toContain("Pages, layouts and slots");
    expect(text((await page("/users")).body)).not.toContain("Pages, layouts and slots");
  });

  it("writes the document's head from the shell: the title and the meta tags", async () => {
    const response = await page("/");
    const head = response.body.slice(0, response.body.indexOf("</head>"));
    expect(head).toContain("<title>Efkit UI</title>");
    expect(head).toContain('name="viewport"');
    // Nothing registered the browser's files in a test: only the payload's own script is in the head.
    expect(head).not.toContain('type="module"');
    expect(head).not.toContain('rel="stylesheet"');
    expect(head).toContain('id="__efkit_ui__"');
    expect(response.body.slice(response.body.indexOf("<body>"))).not.toContain("<title>");
  });

  it("composes the theme with Tailwind classes on the element that shows it", async () => {
    const response = await page("/");
    expect(response.body).toMatch(/<p class="theme-note[^"]*rounded-md[^"]*">/);
    expect(response.body).toMatch(/<span class="accent[^"]*text-purple-700">Tailwind CSS/);
  });

  it("renders the users section with the layout's own data and no detail", async () => {
    const response = await page("/users");
    expect(response.status).toBe(200);
    expect(text(response.body)).toContain("Users 4 in this section");
    expect(text(response.body)).toContain("Ada Lovelace");
    expect(response.body).not.toContain('role="dialog"');
  });

  it("shows the user's page over the list when the route has an id", async () => {
    const response = await page("/users/2");
    expect(response.status).toBe(200);
    expect(response.body).toContain('role="dialog"');
    expect(text(response.body)).toContain("Rear admiral · New York");
    // The list is still there: the detail is a page nested over it.
    expect(text(response.body)).toContain("Katherine Johnson");
  });

  it("answers an unknown id from the nested page's own load", async () => {
    const response = await page("/users/99");
    expect(text(response.body)).toContain("No such user");
  });

  it("loads the dashboard in the page's module scope and reads the request's query", async () => {
    const response = await page("/dashboard?range=week");
    expect(response.status).toBe(200);
    expect(text(response.body)).toContain("Range: week");
    // The query is typed by the route's Schemas: absent, or not one of the three, is `day`.
    expect(text((await page("/dashboard")).body)).toContain("Range: day");
    expect(text((await page("/dashboard?range=year")).body)).toContain("Range: day");
    expect(text(response.body)).toContain(`Node ${process.version}`);
  });

  it("counts visits in one service shared by every request", async () => {
    const first = text((await page("/")).body).match(/Visit #(\d+)/)?.[1];
    const second = text((await page("/")).body).match(/Visit #(\d+)/)?.[1];
    expect(Number(second)).toBe(Number(first) + 1);
  });

  it("answers 404 outside the routes", async () => {
    expect((await page("/nowhere")).status).toBe(404);
  });

  it("loads the server counter from its service for a page whose button calls a server action", async () => {
    const response = await page("/counter");
    expect(response.status).toBe(200);
    expect(text(response.body)).toContain("Server counter");
    expect(response.body).toMatch(/class="count"[^>]*>100</s);
  });

  it("renders the dialog page with nothing open, as the server never asks", async () => {
    const response = await page("/dialog");
    expect(response.status).toBe(200);
    expect(text(response.body)).toContain("Dialogs");
    for (const label of ["Alert", "Confirm", "Prompt", "In an Effect"]) {
      expect(text(response.body)).toContain(label);
    }
    expect(response.body).not.toContain('role="dialog"');
  });

  it("answers a path no page matches with the 404 page, inside the shell, for a browser only", async () => {
    app ??= serve(AppModule, ReactUiPlatform.layer());
    const missing = await app.get("/nothing/here", { accept: "text/html" });
    expect(missing.status).toBe(404);
    expect(text(missing.body)).toContain("404: nothing here");
    expect(text(missing.body)).toContain("No page answers /nothing/here.");
    // The shell wraps it: the app layout's navigation is there.
    expect(text(missing.body)).toContain("Home Users Dashboard");
    const data = await app.get("/nothing/here", { accept: "application/json" });
    expect(data.status).toBe(404);
    expect(data.body).not.toContain("nothing here");
  });
});
