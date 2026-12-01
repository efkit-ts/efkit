import type { HttpEventContext } from "@effex/http";
import { createModuleApplication } from "@effex/app";
import { Module, UseModule } from "@effex/core";
import { EventModule } from "@effex/events";
import { Get, HttpCsrfMiddleware, HttpMiddlewareId, Post, Sse, UseHttp } from "@effex/http";
import { Payload } from "@effex/schema/http";
import { Context, Effect, Layer, Schema } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import { layer } from "../src/server/layer.js";

async function withServer(
  root: new () => object,
  test: (url: string) => Promise<void>,
): Promise<void> {
  await Effect.runPromise(
    Effect.gen(function* () {
      const services = yield* Layer.build(layer({ port: 0 }));
      const server = Context.get(services, HttpServer.HttpServer);
      yield* createModuleApplication(root as never).pipe(
        Effect.provideService(HttpServer.HttpServer, server),
      );
      yield* Effect.promise(() => test(HttpServer.formatAddress(server.address)));
    }).pipe(Effect.scoped),
  );
}

describe("native uWS route registration", () => {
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
    @UseModule(
      EventModule.configure(() => ({
        middleware: [
          {
            middleware: HttpCsrfMiddleware,
            parameters: { secure: false },
            id: HttpMiddlewareId.csrf,
            scope: "global",
          },
        ],
      })),
    )
    class Root {}

    await withServer(Root, async (url) => {
      const form = await fetch(`${url}/form`);
      expect(form.status).toBe(200);
      expect(await form.text()).toBe("form");
      const cookie = form.headers.get("set-cookie")!.split(";")[0]!;
      expect(cookie).toMatch(/^effex_csrf=[0-9a-f]{64}$/);

      const denied = await fetch(`${url}/form`, { method: "POST", headers: { cookie } });
      expect(denied.status).toBe(403);
      await denied.text();
      const accepted = await fetch(`${url}/form`, {
        method: "POST",
        headers: { cookie, "x-csrf-token": cookie.slice("effex_csrf=".length) },
      });
      expect(accepted.status).toBe(200);
      expect(await accepted.text()).toBe("submitted");
    });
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

  it("executes declared routes with path parameters, query and payload without the composed router", async () => {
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
      // Unsupported shapes (the miss below) keep flowing through the catch-all.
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
