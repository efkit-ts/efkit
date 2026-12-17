import type { PageHandler } from "@efkit/ui-platform";
import { Module, UseLayer, serviceKey } from "@efkit/core";
import { Page, UseUi } from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { requestResources } from "../fixtures/request-resources";
import { RequestUser } from "../fixtures/request-user";
import { requestUser } from "../fixtures/request-user-provider";
import { Boom, Late } from "../fixtures/request.tsrx";
import { serviceFacts } from "../fixtures/service-facts";
import { serve } from "./serve";

@Page(Late, "/late")
class LatePage implements PageHandler<string> {
  *handle() {
    const user = yield* serviceKey(RequestUser, this);
    yield* Effect.sleep(150);
    return `late:user-${user.id}`;
  }
}
serviceFacts(LatePage, RequestUser);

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
@UseUi("/", { routes: [LatePage, BoomPage] })
class AppModule {}

const streaming = () => serve(AppModule, RippleUiPlatform.layer({ streaming: true }));

describe("streamed pages", () => {
  it("send the complete document with what handle() loaded", async () => {
    const app = streaming();
    try {
      const response = await app.get("/late");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
      expect(response.body).toContain("<!doctype html>");
      expect(response.body).toContain('id="__efkit_ui__"');
      expect(response.body).toMatch(/late:user-\d+/);
      expect(response.body.endsWith("</html>")).toBe(true);
    } finally {
      await app.close();
    }
  });

  it("answer a shell that fails with the error status, before any byte was sent", async () => {
    Object.assign(requestResources, { acquired: 0, released: 0, sequence: 0 });
    const app = streaming();
    try {
      const response = await app.get("/boom");
      expect(response.status).toBe(500);
      expect(requestResources).toMatchObject({ acquired: 1, released: 1 });
    } finally {
      await app.close();
    }
  });

  it("stop the work a request left behind", async () => {
    Object.assign(requestResources, { acquired: 0, released: 0, sequence: 0 });
    const app = streaming();
    try {
      await app.abandon("/late", 50);
      expect(requestResources).toMatchObject({ acquired: 1, released: 1 });
    } finally {
      await app.close();
    }
  });
});
