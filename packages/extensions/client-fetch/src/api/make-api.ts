import type { HttpClient } from "effect/http";
import { Effect } from "effect";
import { HttpClientRequest } from "effect/http";
import type { ApiMethod, FetchApi } from "../types/api.js";
import { ApiError } from "./api-error.js";

type Params = Readonly<Record<string, unknown>>;

interface CallOptions {
  readonly headers?: Readonly<Record<string, unknown>>;
}

function scalar(value: unknown, what: string) {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  throw new TypeError(`${what} must be a string, number or boolean`);
}

/** Fills the path template from `params`; what the template does not use is the query. */
function expand(template: string, params: Params) {
  const used = new Set<string>();
  const path = template.replace(/\{([^{}]+)\}/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) {
      throw new TypeError(`Missing path parameter ${name} for ${template}`);
    }
    used.add(name);
    return encodeURIComponent(scalar(value, `Path parameter ${name}`));
  });
  return {
    path,
    query: Object.fromEntries(Object.entries(params).filter(([name]) => !used.has(name))),
  };
}

/** Query values follow OpenAPI's default `form` style: an array repeats the name. */
function withQuery(request: HttpClientRequest.HttpClientRequest, query: Params) {
  let result = request;
  for (const [name, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? (value as unknown[]) : [value]) {
      if (item === undefined) {
        continue;
      }
      result = HttpClientRequest.appendUrlParam(
        result,
        name,
        scalar(item, `Query parameter ${name}`),
      );
    }
  }
  return result;
}

const methodRequest = {
  get: HttpClientRequest.make("GET"),
  post: HttpClientRequest.make("POST"),
  put: HttpClientRequest.make("PUT"),
  patch: HttpClientRequest.make("PATCH"),
  delete: HttpClientRequest.make("DELETE"),
} satisfies Record<ApiMethod, unknown>;

/** The typed client over `http`: builds the request from the spec's parameters and types the result. */
export function makeApi<Paths>(http: HttpClient.HttpClient): FetchApi<Paths> {
  const call =
    (method: ApiMethod) =>
    (template: string, params: Params = {}, ...rest: unknown[]) =>
      Effect.gen(function* () {
        const hasBody = method === "post" || method === "put" || method === "patch";
        const body = hasBody ? rest[0] : undefined;
        const options = (hasBody ? rest[1] : rest[0]) as CallOptions | undefined;
        const { path, query } = expand(template, params);
        let request = withQuery(methodRequest[method](path), query);
        const headers = Object.entries(options?.headers ?? {}).filter(
          ([, value]) => value !== undefined,
        );
        if (headers.length > 0) {
          request = HttpClientRequest.setHeaders(
            request,
            Object.fromEntries(
              headers.map(([name, value]) => [name, scalar(value, `Header ${name}`)]),
            ),
          );
        }
        if (body !== undefined) {
          request = HttpClientRequest.bodyJsonUnsafe(request, body);
        }
        const response = yield* http.execute(request);
        const empty =
          response.status === 204 ||
          response.status === 205 ||
          response.headers["content-length"] === "0";
        if (response.status >= 200 && response.status < 300) {
          return empty ? undefined : yield* response.json;
        }
        const failure = empty
          ? undefined
          : yield* Effect.orElseSucceed(response.json, () => undefined);
        return yield* new ApiError({ status: response.status, body: failure, response });
      });
  const api = Object.fromEntries(
    (["get", "post", "put", "patch", "delete"] as const).map((method) => [method, call(method)]),
  );
  return { http, ...api } as unknown as FetchApi<Paths>;
}
