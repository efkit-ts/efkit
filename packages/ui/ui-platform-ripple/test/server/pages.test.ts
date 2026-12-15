import type { UiPageInput, UiPageModule } from "@efkit/ui-platform";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { Layout, Page, UseUi } from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { describe, expect, it } from "vitest";
import { AppLayout, DashboardPage, UserLayout, UserPage } from "../fixtures/app.tsrx";
import { DashboardService } from "../fixtures/dashboard-service";
import { serve } from "./serve";

const record: string[] = [];

@Module()
@UseLayer(DashboardService)
class ServicesModule {}

@Layout(AppLayout)
class AppLayoutModule {}

@Layout(UserLayout, { parent: AppLayoutModule })
class UserLayoutModule {}

@Page(UserPage, "/users")
@UseModule(ServicesModule)
class UsersModule implements UiPageModule<string> {
  *load(input: UiPageInput) {
    record.push("users");
    const dashboard = yield* serviceKey(DashboardService);
    return `section:${dashboard.title()}:${input.path}`;
  }
}

@Page(UserPage, { path: "/:id", parent: UsersModule, layout: UserLayoutModule })
@UseModule(ServicesModule)
class UserModule implements UiPageModule<string> {
  *load(input: UiPageInput) {
    record.push("user");
    return `user:${input.params.id}:${String(input.parents[0])}`;
  }
}

@Page(DashboardPage, { path: "/dashboard", layout: AppLayoutModule })
@UseModule(ServicesModule)
class DashboardModule implements UiPageModule<string> {
  *load() {
    const dashboard = yield* serviceKey(DashboardService);
    return dashboard.title();
  }
}

/** Reads a service its module cannot see. */
@Page(UserPage, "/hidden")
class HiddenModule implements UiPageModule<string> {
  *load() {
    yield* serviceKey(DashboardService);
    return "hidden";
  }
}

@Module()
@UseUi({ path: "/", pages: [UsersModule, UserModule, DashboardModule, HiddenModule] })
class AppModule {}

describe("Ripple pages", () => {
  it("server-renders a page inside its layout, with what load() read from the page's services", async () => {
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/dashboard");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const app = response.body.indexOf('class="app"');
    const status = response.body.indexOf('class="status"');
    expect(app).toBeGreaterThan(-1);
    // The component's query ran on the server in the page's environment: no pending fallback.
    expect(response.body.slice(status, status + 80)).toContain("ok");
    expect(response.body).toContain('class="data"');
    expect(response.body).toContain("Dashboard");
  });

  it("nests a page under its parent's route and layout, running each load() in its module", async () => {
    record.length = 0;
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/users/42");
    expect(response.status).toBe(200);
    const app = response.body.indexOf('class="app"');
    const section = response.body.indexOf('class="users"');
    const user = response.body.indexOf('class="user"');
    expect(app).toBeLessThan(section);
    expect(section).toBeLessThan(user);
    expect(response.body).toContain("section:Dashboard:/users/:id");
    expect(response.body).toContain("user:42");
    expect(record).toEqual(["users", "user"]);
  });

  it("serializes the route, params and data into the hydration payload", async () => {
    const response = await serve(AppModule, RippleUiPlatform.layer()).get("/users/42");
    const payload = /<script id="__efkit_ui__" type="application\/json">([^<]*)<\/script>/.exec(
      response.body,
    )!;
    expect(JSON.parse(payload[1]!)).toMatchObject({
      path: "/users/:id",
      params: { id: "42" },
      data: "user:42:section:Dashboard:/users/:id",
      parents: ["section:Dashboard:/users/:id"],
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
