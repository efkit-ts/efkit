import type { ModuleClass, Provider, Token } from "@efkit/core/contracts";
import { serviceKey } from "@efkit/core";
import { createToken } from "@efkit/core/contracts";
import * as Context from "effect/Context";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";
import type { HttpUse, RegisteredHttpRoute } from "../types/http.js";
import type { HttpPayloadOptions } from "../types/payload.js";
import type { BodyParsers } from "./read-body.js";
import { builtInParser } from "./body-parsers.js";
import { bodySchema } from "./body-schema.js";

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

function moduleParsers(uses: readonly HttpUse[]) {
  const modules = new Map<ModuleClass, Map<string, Token<BodyParser>>>();
  for (const use of uses) {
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

export function parserPlans(
  uses: readonly HttpUse[],
  routes: readonly RegisteredHttpRoute[],
  getPayload: (handler: RegisteredHttpRoute["handler"]) => HttpPayloadOptions | undefined,
) {
  const modules = moduleParsers(uses);
  const providers: { readonly owner: ModuleClass; readonly provider: Provider }[] = [];
  const bindings: {
    readonly handler: RegisteredHttpRoute["handler"];
    readonly token: Token<BodyParsers>;
  }[] = [];
  for (const route of routes) {
    const body = getPayload(route.handler)?.body;
    if (!body) {
      continue;
    }
    const owner = route.owner;
    const custom = modules.get(owner) ?? new Map<string, Token<BodyParser>>();
    const descriptor = bodySchema(body);
    const explicit = descriptor.parser;
    if (
      descriptor.contentType &&
      !explicit &&
      !custom.has(descriptor.contentType) &&
      !builtInParser(descriptor.contentType)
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
    const plan = createToken<BodyParsers>(`http:parsers:${route.handler.name}`);
    providers.push({
      owner,
      provider: {
        token: plan,
        *use() {
          const instances: BodyParser[] = [];
          for (const token of tokens) {
            instances.push(yield* serviceKey(token));
          }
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
    bindings.push({ handler: route.handler, token: plan });
  }
  return { providers, bindings };
}
