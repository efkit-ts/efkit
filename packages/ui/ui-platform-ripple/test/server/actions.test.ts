import type { UiPageModule } from "@efkit/ui-platform";
import { Module, UseLayer, UseModule, serviceKey } from "@efkit/core";
import { Page, UseUi } from "@efkit/ui-platform";
import { RipplePlatform } from "@efkit/ui-platform-ripple";
import { runtime } from "@ripple-ts/adapter-node";
import { parse, stringify } from "devalue";
import { describe, expect, it } from "vitest";
import type { Serving } from "./serve";
import { CounterButton } from "../fixtures/actions.tsrx";
import * as actions from "../fixtures/actions.tsrx";
import { CounterService } from "../fixtures/counter-service";
import { serve } from "./serve";

/** The root-relative path Ripple's compiler hashes the fixture's server functions under. */
const entry = "/packages/ui/ui-platform-ripple/test/fixtures/actions.tsrx";

@Module()
@UseLayer(CounterService)
class CounterServices {}

/** A page whose module sees `CounterService`. */
@Page(CounterButton, "/counter")
@UseModule(CounterServices)
class CounterModule implements UiPageModule<number> {
  *load() {
    const counter = yield* serviceKey(CounterService);
    return counter.value;
  }
}

/** A page whose module does not. */
@Page(CounterButton, "/elsewhere")
class ElsewhereModule {}

@Module()
@UseModule(RipplePlatform.configure({ serverFunctions: { [entry]: actions._$_server_$_ } }))
@UseUi({ pages: [CounterModule, ElsewhereModule] })
class AppModule {}

/** Posts one server-function call as Ripple's client does: devalue arguments, the page in a header. */
const call = (app: Serving, name: string, args: unknown[], page?: string) =>
  app.post(`/_$_ripple_rpc_$_/${runtime.hash(`${entry}#${name}`)}`, stringify(args), {
    "content-type": "application/json",
    ...(page ? { "x-efkit-page": page } : {}),
  });

describe("Ripple server functions", () => {
  it("serve a page whose server function the renderer registered", async () => {
    const app = serve(AppModule);
    try {
      const response = await app.get("/counter");
      expect(response.status).toBe(200);
      expect(response.body).toContain('class="count"');
    } finally {
      await app.close();
    }
  });

  it("run in the page's environment and reuse the application's service across calls", async () => {
    const app = serve(AppModule);
    try {
      const first = await call(app, "bump", [-2], "/counter");
      expect(first.status).toBe(200);
      expect(parse(first.body)).toEqual({ value: 98 });
      const second = await call(app, "bump", [3], "/counter");
      expect(parse(second.body)).toEqual({ value: 101 });
      const stats = await call(app, "stats", [], "/counter");
      expect(parse(stats.body)).toEqual({ value: "counter is 101" });
    } finally {
      await app.close();
    }
  });

  it("fail when the page's module cannot see the service the function reads", async () => {
    const app = serve(AppModule);
    try {
      const response = await call(app, "bump", [1], "/elsewhere");
      expect(response.status).toBe(500);
      expect(JSON.parse(response.body).error).toContain("cannot access provider");
    } finally {
      await app.close();
    }
  });

  it("answer 404 for a call that names no page or no declared function", async () => {
    const app = serve(AppModule);
    try {
      expect((await call(app, "bump", [1])).status).toBe(404);
      expect((await call(app, "missing", [], "/counter")).status).toBe(404);
    } finally {
      await app.close();
    }
  });
});
