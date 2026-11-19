import { createModuleApplication } from "@effex/app";
import { Module } from "@effex/core";
import { Payload, Post, UseHttp } from "@effex/http";
import { layer } from "@effex/http-uws";
import {
  Body,
  Controller,
  HttpCode,
  Module as NestModule,
  Param,
  Post as NestPost,
  Query,
  ValidationPipe,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ExpressAdapter } from "@nestjs/platform-express";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { IsIn, IsInt, IsString, Matches, Max, Min, MinLength } from "class-validator";
import { Context, Effect, Exit, Layer, References, Schema, Scope } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { expect, it } from "vitest";
import { ComparisonHttpClient } from "./fixtures/http-client.js";
import type { HttpEventContext, HttpPayloadContext } from "@effex/http";
import type { Type } from "@nestjs/common";

const route = "/orders/:id";
const digits = /^[0-9]+$/;
const views = ["brief", "full"] as const;
const input = {
  path: Schema.Struct({ id: Schema.String.check(Schema.isPattern(digits)) }),
  query: Schema.Struct({ view: Schema.Literals(views) }),
  body: Schema.Struct({
    name: Schema.String.check(Schema.isMinLength(1)),
    count: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
  }),
};

function echo(path: unknown, query: unknown, body: unknown) {
  return { path, query, body };
}

@Post(route)
class Raw {
  handle(context: HttpEventContext) {
    return Effect.gen(function* () {
      return HttpServerResponse.jsonUnsafe(
        echo(
          yield* HttpRouter.params,
          yield* HttpServerRequest.ParsedSearchParams,
          yield* context.request.json,
        ),
      );
    });
  }
}

@Post(route)
@Payload(input)
class Validated {
  handle({ payload }: HttpPayloadContext<typeof input>) {
    return HttpServerResponse.jsonUnsafe(echo(payload.path, payload.query, payload.body));
  }
}

async function effex(resources: AsyncDisposableStack, validate: boolean) {
  @Module()
  @UseHttp({ handlers: [validate ? Validated : Raw] })
  class Root {}
  const scope = await Effect.runPromise(Scope.make());
  resources.defer(() => Effect.runPromise(Scope.close(scope, Exit.void)));
  const server = await Effect.runPromise(
    Layer.buildWithScope(layer({ host: "127.0.0.1", port: 0 }), scope).pipe(
      Effect.map((services) => Context.get(services, HttpServer.HttpServer)),
    ),
  );
  await Effect.runPromise(
    createModuleApplication(Root, { config: { logger: { level: "None" } } }).pipe(
      Effect.provideService(HttpServer.HttpServer, server),
      Effect.provideService(Scope.Scope, scope),
      Effect.provideService(References.MinimumLogLevel, "None"),
    ),
  );
  return HttpServer.formatAddress(server.address);
}

class PathDto {
  declare id: string;
}
class QueryDto {
  declare view: string;
}
class BodyDto {
  declare name: string;
  declare count: number;
}
Matches(digits)(PathDto.prototype, "id");
IsIn(views)(QueryDto.prototype, "view");
IsString()(BodyDto.prototype, "name");
MinLength(1)(BodyDto.prototype, "name");
IsInt()(BodyDto.prototype, "count");
Min(1)(BodyDto.prototype, "count");
Max(100)(BodyDto.prototype, "count");

async function nest(resources: AsyncDisposableStack, validate: boolean, express: boolean) {
  class Routes {
    handle(path: PathDto, query: QueryDto, body: BodyDto) {
      return echo(path, query, body);
    }
  }
  const target = Routes.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(target, "handle")!;
  Controller()(Routes);
  NestPost(route)(target, "handle", descriptor);
  HttpCode(200)(target, "handle", descriptor);
  // Explicit DTOs allow real Nest pipes without legacy decorator or emitted param-type metadata.
  const pipes = (expectedType: Type<unknown>) =>
    validate ? [new ValidationPipe({ expectedType, transform: true, whitelist: true })] : [];
  Param(...pipes(PathDto))(target, "handle", 0);
  Query(...pipes(QueryDto))(target, "handle", 1);
  Body(...pipes(BodyDto))(target, "handle", 2);
  class Root {}
  NestModule({ controllers: [Routes] })(Root);
  const adapter = express ? new ExpressAdapter() : new FastifyAdapter({ logger: false });
  if (adapter instanceof ExpressAdapter) {
    adapter.disable("etag");
    adapter.disable("x-powered-by");
  }
  const app = await NestFactory.create(Root, adapter, { logger: false, abortOnError: false });
  resources.defer(() => app.close());
  await app.listen(0, "127.0.0.1");
  return app.getUrl();
}

const path = "/orders/42?view=brief";
const body = { name: "Ada", count: 2 };
const post = (value: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(value),
});
const request = post(body);

async function check(client: ComparisonHttpClient, validate: boolean) {
  expect(JSON.parse(await client.request(path, request))).toEqual(
    echo({ id: "42" }, { view: "brief" }, body),
  );
  for (const [url, value] of [
    ["/orders/abc?view=brief", body],
    ["/orders/42?view=other", body],
    [path, { name: "", count: 2 }],
    [path, { name: "Ada", count: 101 }],
    [path, { name: "Ada", count: "2" }],
  ] as const) {
    const sent = client.request(url, post(value));
    if (validate) {
      await expect(sent).rejects.toThrow(/^HTTP 400 /);
    } else {
      expect(JSON.parse(await sent).body).toEqual(value);
    }
  }
}

it("HTTP POST: path, query and JSON body / keep-alive / concurrency 1", async ({ bench }) => {
  await using resources = new AsyncDisposableStack();
  const targets = [];
  for (const validate of [false, true]) {
    for (const [name, url] of [
      ["Effex/uWS", await effex(resources, validate)],
      ["NestJS/Fastify", await nest(resources, validate, false)],
      ["NestJS/Express", await nest(resources, validate, true)],
    ] as const) {
      const client = resources.use(new ComparisonHttpClient(url));
      await check(client, validate);
      targets.push({ name: `${name} / validation ${validate ? "on" : "off"}`, client });
    }
  }
  for (let round = 0; round < targets.length; round++) {
    const order = [...targets.slice(round), ...targets.slice(0, round)];
    await bench.compare(
      ...order.map(({ name, client }) =>
        bench(`${name} / round ${round + 1}`, () => client.request(path, request)),
      ),
      { time: 500, warmupTime: 250, iterations: 10, warmupIterations: 5 },
    );
  }
}, 120_000);
