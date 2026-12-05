import type { AppMiddlewareEntry } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import { createModuleApplication } from "@efkit/app";
import { Module, serviceKey, UseModule } from "@efkit/core";
import {
  Get,
  HttpCsrfMiddleware,
  HttpMiddlewareId,
  Post,
  RecordExports,
  RecordImports,
  Sse,
  UseHttp,
} from "@efkit/http";
import { layer } from "@efkit/http-uws";
import { Payload } from "@efkit/schema/http";
import { Context, Effect, Layer, Schema } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { PeopleModule } from "../src/modules/people/people.module.js";

async function withServer(
  root: new () => object,
  test: (url: string) => Promise<void>,
  middleware: readonly AppMiddlewareEntry[] = [],
): Promise<void> {
  await Effect.runPromise(
    Effect.gen(function* () {
      const services = yield* Layer.build(layer({ port: 0 }));
      const server = Context.get(services, HttpServer.HttpServer);
      yield* createModuleApplication(root as never, { events: { middleware } }).pipe(
        Effect.provideService(HttpServer.HttpServer, server),
      );
      yield* Effect.promise(() => test(HttpServer.formatAddress(server.address)));
    }).pipe(Effect.scoped),
  );
}

describe("Efkit HTTP routes on uWS", () => {
  it("sends a CSRF cookie on GET and requires the matching header on POST", async () => {
    @Get("/form")
    class Form {
      handle() {
        return HttpServerResponse.text("form");
      }
    }
    @Post("/form")
    class Submit {
      handle() {
        return HttpServerResponse.text("submitted");
      }
    }
    @Module()
    @UseHttp({ handlers: [Form, Submit] })
    class Root {}

    await withServer(
      Root,
      async (url) => {
        const form = await fetch(`${url}/form`);
        expect(form.status).toBe(200);
        expect(await form.text()).toBe("form");
        const cookie = form.headers.get("set-cookie")!.split(";")[0]!;
        expect(cookie).toMatch(/^efkit_csrf=[0-9a-f]{64}$/);

        const denied = await fetch(`${url}/form`, { method: "POST", headers: { cookie } });
        expect(denied.status).toBe(403);
        await denied.text();
        const accepted = await fetch(`${url}/form`, {
          method: "POST",
          headers: { cookie, "x-csrf-token": cookie.slice("efkit_csrf=".length) },
        });
        expect(accepted.status).toBe(200);
        expect(await accepted.text()).toBe("submitted");
      },
      [
        {
          middleware: HttpCsrfMiddleware,
          parameters: { secure: false },
          id: HttpMiddlewareId.csrf,
        },
      ],
    );
  });

  it("closes a pending SSE iterator on disconnect and stops pulling events", async () => {
    const pulling = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<IteratorResult<string>>();
    const closed = Promise.withResolvers<void>();
    let pulls = 0;
    @Sse("/feed")
    class Feed {
      handle(): AsyncIterable<string> {
        return {
          [Symbol.asyncIterator]() {
            return {
              async next() {
                if (++pulls === 1) {
                  return { done: false, value: "first" };
                }
                pulling.resolve();
                return pending.promise;
              },
              async return() {
                pending.resolve({ done: true, value: undefined });
                closed.resolve();
                return { done: true, value: undefined };
              },
            };
          },
        };
      }
    }

    @Module()
    @UseHttp({ handlers: [Feed] })
    class Root {}

    await withServer(Root, async (url) => {
      const controller = new AbortController();
      try {
        const res = await fetch(`${url}/feed`, { signal: controller.signal });
        expect(res.headers.get("content-type")).toBe("text/event-stream");
        const reader = res.body!.getReader();
        expect(new TextDecoder().decode((await reader.read()).value)).toBe(
          "event: message\ndata: first\n\n",
        );
        await pulling.promise;
        controller.abort();
        await expect(reader.read()).rejects.toMatchObject({ name: "AbortError" });
        await closed.promise;
        expect(pulls).toBe(2);
      } finally {
        controller.abort();
        pending.resolve({ done: true, value: undefined });
      }
    });
  });

  it("executes declared routes with path parameters, query and payload", async () => {
    let executions = 0;
    @Get("/users/:user_id")
    class Show {
      handle(context: HttpEventContext) {
        executions += 1;
        const url = new URL(context.request.url, "http://localhost");
        return HttpServerResponse.jsonUnsafe({
          id: url.pathname.split("/")[2],
          role: url.searchParams.get("role"),
          agent: context.request.headers["user-agent"],
        });
      }
    }
    @Post("/users")
    @Payload({ body: Schema.Struct({ name: Schema.String }) })
    class Create {
      handle(context: HttpEventContext & { payload: { body: { name: string } } }) {
        return HttpServerResponse.jsonUnsafe(
          { created: context.payload.body.name },
          { status: 201 },
        );
      }
    }
    @Module()
    @UseHttp({ handlers: [Show, Create] })
    class Root {}
    await withServer(Root, async (url) => {
      const shown = await fetch(`${url}/users/7?role=admin`, {
        headers: { "user-agent": "native-test" },
      });
      expect(shown.status).toBe(200);
      expect(await shown.json()).toEqual({ id: "7", role: "admin", agent: "native-test" });
      expect(executions).toBe(1);
      const created = await fetch(`${url}/users`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '{"name":"Ada"}',
      });
      expect(created.status).toBe(201);
      expect(await created.json()).toEqual({ created: "Ada" });
      const missing = await fetch(`${url}/missing`);
      expect(missing.status).toBe(404);
    });
  });

  it("decodes percent-encoded path parameters", async () => {
    @Get("/files/:name")
    @Payload({ path: Schema.Struct({ name: Schema.String }) })
    class File {
      handle(context: HttpEventContext & { payload: { path: { name: string } } }) {
        return HttpServerResponse.text(context.payload.path.name);
      }
    }
    @Module()
    @UseHttp({ handlers: [File] })
    class Root {}
    await withServer(Root, async (url) => {
      const response = await fetch(`${url}/files/a%20b.txt`);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("a b.txt");
    });
  });
});

/** The example source is not compiled under Vitest, so class reads stay unbound and take the Effect context. */
async function withPeople(test: (url: string) => Promise<void>) {
  await Effect.runPromise(
    Effect.gen(function* () {
      const services = yield* Layer.build(layer({ port: 0 }));
      const server = Context.get(services, HttpServer.HttpServer);
      yield* createModuleApplication(PeopleRoot).pipe(
        Effect.provideService(HttpServer.HttpServer, server),
        Effect.provideService(serviceKey(RecordImports), new RecordImports()),
        Effect.provideService(serviceKey(RecordExports), new RecordExports()),
      );
      yield* Effect.promise(() => test(HttpServer.formatAddress(server.address)));
    }).pipe(Effect.scoped),
  );
}

@Module()
@UseModule(PeopleModule)
class PeopleRoot {}

describe("people record routes on uWS", () => {
  it("imports a CSV body row by row and exports the sample people as CSV", async () => {
    await withPeople(async (url) => {
      const imported = await fetch(`${url}/people/import`, {
        method: "POST",
        headers: { "content-type": "text/csv" },
        body: "name,age\nAda,36\nGrace,45\nLinus,28\n",
      });
      expect(imported.status).toBe(200);
      expect(await imported.json()).toEqual({ imported: 3 });
      const exported = await fetch(`${url}/people/export`);
      expect(exported.status).toBe(200);
      expect(exported.headers.get("content-type")).toBe("text/csv; charset=utf-8");
      expect(await exported.text()).toBe("name,age\r\nAda,36\r\nGrace,45\r\n");
    });
  });

  it("does not import a body with another media type", async () => {
    await withPeople(async (url) => {
      const rejected = await fetch(`${url}/people/import`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '[{"name":"Ada","age":36}]',
      });
      expect(rejected.status).toBeGreaterThanOrEqual(400);
      await rejected.text();
    });
  });
});
