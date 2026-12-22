import type { PageHandler } from "@efkit/ui-platform";
import { Module, UseLayer, UseModule, serviceKey } from "@efkit/core";
import { Get, UseHttp } from "@efkit/http";
import { Page, UseUi } from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { requestResources } from "../fixtures/request-resources";
import { RequestUser } from "../fixtures/request-user";
import { requestUser } from "../fixtures/request-user-provider";
import { Boom, RequestFacts } from "../fixtures/request.tsrx";
import { serviceFacts } from "../fixtures/service-facts";
import { serve } from "./serve";

@Get("/api/users")
class ListUsers {
  handle() {
    return HttpServerResponse.json([{ id: 1 }, { id: 2 }]);
  }
}

@Page(RequestFacts, "/request")
class RequestPage implements PageHandler<string> {
  *handle() {
    const user = yield* serviceKey(RequestUser, this);
    return `load:user-${user.id}`;
  }
}
serviceFacts(RequestPage, RequestUser);

@Page(RequestFacts, "/slow")
class SlowPage implements PageHandler<string> {
  *handle() {
    yield* serviceKey(RequestUser, this);
    yield* Effect.sleep(2000);
    return "slow";
  }
}
serviceFacts(SlowPage, RequestUser);

/** Acquires a request value, then its component fails the render. */
@Page(Boom, "/boom")
class BoomPage implements PageHandler<string> {
  *handle() {
    yield* serviceKey(RequestUser, this);
    return "never rendered";
  }
}
serviceFacts(BoomPage, RequestUser);

@Module()
@UseLayer(requestUser)
@UseUi("/", { routes: [RequestPage, SlowPage, BoomPage] })
class PagesModule {}

@Module()
@UseHttp({ handlers: [ListUsers] })
class ApiModule {}

@Module()
@UseModule(ApiModule)
@UseModule(PagesModule)
class AppModule {}

const counts = () => ({ ...requestResources });

describe("concurrent page requests", () => {
  it("give concurrent requests their own request-lifetime values and release each", async () => {
    Object.assign(requestResources, { acquired: 0, released: 0, sequence: 0 });
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const [first, second] = await Promise.all([app.get("/request"), app.get("/request")]);
      const loads = [first, second].map(
        (response) => new RegExp('class="load"><!--\\[-->([^<]*)').exec(response.body)![1]!,
      );
      expect(new Set(loads).size).toBe(2);
      expect(counts()).toMatchObject({ acquired: 2, released: 2 });
    } finally {
      await app.close();
    }
  });

  it("release the request's values when the render fails", async () => {
    Object.assign(requestResources, { acquired: 0, released: 0, sequence: 0 });
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const response = await app.get("/boom");
      expect(response.status).toBe(500);
      expect(counts()).toMatchObject({ acquired: 1, released: 1 });
    } finally {
      await app.close();
    }
  });

  it("stop an abandoned request's work and release its values", async () => {
    Object.assign(requestResources, { acquired: 0, released: 0, sequence: 0 });
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      await app.abandon("/slow", 50);
      expect(counts()).toMatchObject({ acquired: 1, released: 1 });
    } finally {
      await app.close();
    }
  });

  it("serve API handlers and pages from one application", async () => {
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const api = await app.get("/api/users");
      expect(api.status).toBe(200);
      expect(JSON.parse(api.body)).toEqual([{ id: 1 }, { id: 2 }]);
      const page = await app.get("/boom");
      expect(page.status).toBe(500);
      expect((await app.get("/nowhere")).status).toBe(404);
    } finally {
      await app.close();
    }
  });
});
