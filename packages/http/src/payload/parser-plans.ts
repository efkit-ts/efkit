import { createToken } from "@effex/core/contracts";
import { Context } from "effect";
import { bodySchema } from "./body-schema.js";
import type { ModuleClass, ModuleContribution, ModuleGraph, Token } from "@effex/core/contracts";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";
import type { RegisteredHttpRoute } from "../types/http.js";
import type { HttpPayloadOptions } from "../types/payload.js";

type ParserPlan = {
  readonly custom: ReadonlyMap<string, BodyParser>;
  readonly explicit?: BodyParser;
};

function isToken(value: unknown): value is Token<BodyParser> {
  return typeof value === "symbol" || typeof value === "function" || Context.isKey(value);
}

function addParsers(entries: Map<string, Token<BodyParser>>, config: object) {
  for (const [mediaType, token] of Object.entries(config)) {
    if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(mediaType) || !isToken(token)) {
      throw new TypeError("Invalid HTTP body parser registration");
    }
    if (entries.has(mediaType)) {
      throw new Error(`Duplicate HTTP body parser for ${mediaType}`);
    }
    entries.set(mediaType, token);
  }
}

function moduleParsers(graph: ModuleGraph, httpModule: ModuleClass) {
  const modules = new Map<ModuleClass, Map<string, Token<BodyParser>>>();
  for (const use of graph.uses) {
    if (use.module !== httpModule || use.options === undefined) {
      continue;
    }
    if (!use.options || typeof use.options !== "object" || !("bodyParser" in use.options)) {
      continue;
    }
    const config = use.options.bodyParser;
    if (config === undefined) {
      continue;
    }
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      throw new TypeError("HTTP bodyParser must be a media type to parser token map");
    }
    const entries = modules.get(use.owner) ?? new Map<string, Token<BodyParser>>();
    addParsers(entries, config);
    modules.set(use.owner, entries);
  }
  return modules;
}

function isBuiltIn(mediaType: string) {
  return (
    mediaType === "application/json" ||
    mediaType === "text/plain" ||
    mediaType === "application/x-www-form-urlencoded" ||
    /^application\/[a-z0-9!#$&^_.+-]+\+json$/.test(mediaType)
  );
}

export function parserPlans(
  graph: ModuleGraph,
  httpModule: ModuleClass,
  routes: readonly RegisteredHttpRoute[],
  owners: ReadonlyMap<RegisteredHttpRoute["handler"], ModuleClass>,
  getPayload: (handler: RegisteredHttpRoute["handler"]) => HttpPayloadOptions | undefined,
) {
  const modules = moduleParsers(graph, httpModule);
  const ownedProviders: NonNullable<ModuleContribution["ownedProviders"]>[number][] = [];
  const grants: NonNullable<ModuleContribution["grants"]>[number][] = [];
  const bindings: {
    readonly handler: RegisteredHttpRoute["handler"];
    readonly token: Token<ParserPlan>;
  }[] = [];
  for (const route of routes) {
    const body = getPayload(route.handler)?.body;
    if (!body) {
      continue;
    }
    const owner = owners.get(route.handler);
    if (!owner) {
      throw new Error(`Missing HTTP handler owner: ${route.handler.name}`);
    }
    const custom = modules.get(owner) ?? new Map<string, Token<BodyParser>>();
    const descriptor = bodySchema(body);
    const explicit = descriptor.parser;
    if (
      descriptor.contentType &&
      !explicit &&
      !custom.has(descriptor.contentType) &&
      !isBuiltIn(descriptor.contentType)
    ) {
      throw new TypeError(`HTTP body contentType has no parser: ${descriptor.contentType}`);
    }
    const entries = [...custom];
    const tokens = [
      ...new Set([...entries.map(([, token]) => token), ...(explicit ? [explicit] : [])]),
    ];
    if (!tokens.length) {
      continue;
    }
    const plan = createToken<ParserPlan>(`http:parsers:${route.handler.name}`);
    ownedProviders.push({
      owner,
      provider: {
        token: plan,
        inject: tokens,
        useFactory: (...instances: BodyParser[]) => {
          for (const instance of instances) {
            if (!instance || typeof instance.parse !== "function") {
              throw new TypeError("HTTP body parser must implement parse(request)");
            }
          }
          const byToken = new Map(tokens.map((token, index) => [token, instances[index]!]));
          return {
            custom: new Map(entries.map(([mediaType, token]) => [mediaType, byToken.get(token)!])),
            ...(explicit ? { explicit: byToken.get(explicit)! } : {}),
          };
        },
      },
    });
    grants.push({ owner: httpModule, token: plan });
    bindings.push({ handler: route.handler, token: plan });
  }
  return { ownedProviders, grants, bindings };
}
