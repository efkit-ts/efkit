import type {
  LayoutInput,
  LayoutModule,
  PageInput,
  PageModule,
  SlotInput,
  SlotModule,
} from "@efkit/ui-platform";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { Layout, Page, Slot, UseUi } from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { describe, expect, it } from "vitest";
import { AppLayout, DashboardPage, UserLayout, UserDetail, UserPage } from "../fixtures/app.tsrx";
import { DashboardService } from "../fixtures/dashboard-service";
import { serve } from "./serve";

const record: string[] = [];

@Module()
@UseLayer(DashboardService)
class ServicesModule {}

@Layout(AppLayout, "/")
class AppLayoutModule implements LayoutModule<string> {
  *load() {
    record.push("app");
    return "app";
  }
}

@Layout(UserLayout, "/users")
@UseModule(ServicesModule)
class UserLayoutModule implements LayoutModule<string> {
  *load(input: LayoutInput) {
    record.push("users");
    const dashboard = yield* serviceKey(DashboardService);
    return `section:${dashboard.title()}:${input.path}`;
  }
}

@Slot(UserDetail, "UserDetailSlot")
class UserDetailSlot implements SlotModule<string> {
  *load({ params }: SlotInput) {
    record.push("detail");
    return `detail:${params.id}`;
  }
}

/** The list, with the detail as a slot: `/users` shows the list, `/users/:id` the list with it. */
@Page(UserPage, { path: "/users/:id?", slots: ["UserDetailSlot"] })
@UseModule(ServicesModule)
class UsersModule implements PageModule<string> {
  *load(input: PageInput) {
    record.push("page");
    return `user:${input.params.id ?? "all"}`;
  }
}

@Page(DashboardPage, "/dashboard")
@UseModule(ServicesModule)
class DashboardModule implements PageModule<string> {
  *load() {
    const dashboard = yield* serviceKey(DashboardService);
    return dashboard.title();
  }
}

/** Reads a service its module cannot see. */
@Page(UserPage, "/hidden")
class HiddenModule implements PageModule<string> {
  *load() {
    yield* serviceKey(DashboardService);
    return "hidden";
  }
}

@Module()
@UseUi({
  path: "/",
  routes: [
    AppLayoutModule,
    UserLayoutModule,
    UsersModule,
    UserDetailSlot,
    DashboardModule,
    HiddenModule,
  ],
})
class AppModule {}

describe("Ripple routes", () => {
  it("server-renders a page inside the layouts its route sits under, with what load() read", async () => {
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/dashboard");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const app = response.body.indexOf('class="app"');
    const data = response.body.indexOf('class="data"');
    const status = response.body.indexOf('class="status"');
    expect(app).toBeGreaterThan(-1);
    expect(app).toBeLessThan(data);
    // The component's query ran on the server in the page's environment: no pending fallback.
    expect(response.body.slice(status, status + 80)).toContain("ok");
    expect(response.body).toContain("Dashboard");
    expect(response.body).toContain("http://localhost/dashboard");
  });

  it("renders a page inside every layout by path, running each load() in its module, outermost first", async () => {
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
    // The slot rendered where the page wrote it, with its own load()'s data.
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

  it("answers 500 when a page's load() reads a service its module cannot see", async () => {
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/hidden");
    expect(response.status).toBe(500);
  });

  it("answers 404 outside the pages", async () => {
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/nowhere");
    expect(response.status).toBe(404);
  });
});
