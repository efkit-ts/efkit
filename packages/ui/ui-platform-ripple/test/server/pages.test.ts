import type { EventContext } from "@efkit/events";
import type {
  LayoutHandler,
  LayoutInput,
  PageHandler,
  PageInput,
  SlotHandler,
  SlotInput,
} from "@efkit/ui-platform";
import { Module, UseLayer, UseModule } from "@efkit/core";
import { Layout, Page, Slot, UseUi } from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { describe, expect, it } from "vitest";
import { AppLayout, DashboardPage, UserLayout, UserDetail, UserPage } from "../fixtures/app.tsrx";
import { dashboardService } from "../fixtures/dashboard-provider";
import { DashboardService } from "../fixtures/dashboard-service";
import { serve } from "./serve";

const record: string[] = [];

@Layout(AppLayout, "/")
class AppLayoutHandler implements LayoutHandler<string> {
  *handle() {
    record.push("app");
    return "app";
  }
}

@Layout(UserLayout, "/users")
class UserLayoutHandler implements LayoutHandler<string> {
  *handle({ input }: EventContext<LayoutInput>) {
    record.push("users");
    const dashboard = yield* DashboardService;
    return `section:${dashboard.title()}:${input.path}`;
  }
}

@Slot(UserDetail, "UserDetailSlot")
class UserDetailSlot implements SlotHandler<string> {
  *handle({ input }: EventContext<SlotInput>) {
    record.push("detail");
    return `detail:${input.params.id}`;
  }
}

/** The list, with the detail as a slot: `/users` shows the list, `/users/:id` the list with it. */
@Page(UserPage, { path: "/users/:id?", slots: ["UserDetailSlot"] })
class UsersPage implements PageHandler<string> {
  *handle({ input }: EventContext<PageInput>) {
    record.push("page");
    return `user:${input.params.id ?? "all"}`;
  }
}

@Page(DashboardPage, "/dashboard")
class DashboardPageHandler implements PageHandler<string> {
  *handle() {
    const dashboard = yield* DashboardService;
    return dashboard.title();
  }
}

/** Reads a service its module cannot see. */
@Page(UserPage, "/hidden")
class HiddenPage implements PageHandler<string> {
  *handle() {
    yield* DashboardService;
    return "hidden";
  }
}

/** Each module provides what the handlers and components it mounts read. */
@Module()
@UseLayer(dashboardService)
@UseUi("/", {
  routes: [AppLayoutHandler, UserLayoutHandler, UsersPage, UserDetailSlot, DashboardPageHandler],
})
class ServicesModule {}

@Module()
@UseUi("/", { routes: [HiddenPage] })
class HiddenModule {}

@Module()
@UseModule(ServicesModule)
@UseModule(HiddenModule)
class AppModule {}

describe("Ripple routes", () => {
  it("server-renders a page inside the layouts its route sits under, with what handle() read", async () => {
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/dashboard");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const app = response.body.indexOf('class="app"');
    const data = response.body.indexOf('class="data"');
    expect(app).toBeGreaterThan(-1);
    expect(app).toBeLessThan(data);
    expect(response.body).toContain("Dashboard");
    expect(response.body).toContain("http://localhost/dashboard");
  });

  it("renders a page inside every layout by path, running each handle() in its module, outermost first", async () => {
    record.length = 0;
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/users/42?q=x");
    expect(response.status).toBe(200);
    const app = response.body.indexOf('class="app"');
    const section = response.body.indexOf('class="users"');
    const user = response.body.indexOf('class="user"');
    const modal = response.body.indexOf('class="modal"');
    expect(app).toBeLessThan(section);
    expect(section).toBeLessThan(user);
    expect(user).toBeLessThan(modal);
    expect(response.body).toContain("section:Dashboard:/users");
    // Each layout renders with its own data, not the page's: the section heading is the layout's.
    expect(/<h2[^>]*>(?:<!--\[-->)?section:Dashboard:\/users/.test(response.body)).toBe(true);
    expect(/<h1[^>]*>Users (?:<!--\[-->)?app/.test(response.body)).toBe(true);
    expect(response.body).toContain("user:42");
    expect(/<p class="query">(?:<!--\[-->)?x/.test(response.body)).toBe(true);
    // The slot rendered where the page wrote it, with its own handle()'s data.
    expect(/<div class="modal">(?:<!--\[-->)?detail:42/.test(response.body)).toBe(true);
    expect(record).toEqual(["app", "users", "page", "detail"]);
  });

  it("matches the same page without its optional param", async () => {
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/users");
    expect(response.status).toBe(200);
    expect(response.body).toContain("user:all");
  });

  it("serializes the route, params, data, layouts, context and slots into the hydration payload", async () => {
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/users/42?q=x");
    const payload = /<script id="__efkit_ui__" type="application\/json">([^<]*)<\/script>/.exec(
      response.body,
    )!;
    expect(JSON.parse(payload[1]!)).toEqual({
      plan: expect.any(String),
      path: "/users/:id?",
      params: { id: "42" },
      data: "user:42",
      parents: ["app", "section:Dashboard:/users"],
      context: { url: "http://localhost/users/42?q=x", query: { q: "x" } },
      slots: { UserDetailSlot: "detail:42" },
    });
  });

  it("answers 500 when a page's handle() reads a service its module cannot see", async () => {
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/hidden");
    expect(response.status).toBe(500);
  });

  it("answers 404 outside the pages", async () => {
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/nowhere");
    expect(response.status).toBe(404);
  });
});
