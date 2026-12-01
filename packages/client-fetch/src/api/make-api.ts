import type { HttpClient } from "effect/http";
import { Effect } from "effect";
import { HttpClientRequest } from "effect/http";
import type { ApiMethod, FetchApi } from "../types/api.js";
import { ApiError } from "./api-error.js";

interface CallOptions {
  readonly path?: Readonly<Record<string, unknown>>;
  readonly query?: Readonly<Record<string, unknown>>;
  readonly headers?: Readonly<Record<string, unknown>>;
  readonly body?: unknown;
}

function scalar(value: unknown, what: string) {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  throw new TypeError(`${what} must be a string, number or boolean`);
}

function expand(template: string, params: CallOptions["path"]) {
  return template.replace(/\{([^}]+)\}/g, (_, name: string) => {
    const value = params?.[name];
    if (value === undefined) {
      throw new TypeError(`Missing path parameter ${name} for ${template}`);
    }
    return encodeURIComponent(scalar(value, `Path parameter ${name}`));
  });
}

/** Query values follow OpenAPI's default `form` style: an array repeats the name. */
function withQuery(request: HttpClientRequest.HttpClientRequest, query: CallOptions["query"]) {
  let result = request;
  for (const [name, value] of Object.entries(query ?? {})) {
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
  head: HttpClientRequest.make("HEAD"),
} satisfies Record<ApiMethod, unknown>;

/** The typed client over `http`: builds the request from the spec's parameters and types the result. */
export function makeApi<Paths>(http: HttpClient.HttpClient): FetchApi<Paths> {
  const call =
    (method: ApiMethod) =>
    (path: string, options: CallOptions = {}) =>
      Effect.gen(function* () {
        let request = withQuery(methodRequest[method](expand(path, options.path)), options.query);
        const headers = Object.entries(options.headers ?? {}).filter(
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
        if (options.body !== undefined) {
          request = HttpClientRequest.bodyJsonUnsafe(request, options.body);
        }
        const response = yield* http.execute(request);
        const empty =
          response.status === 204 ||
          response.status === 205 ||
          response.headers["content-length"] === "0";
        if (response.status >= 200 && response.status < 300) {
          return empty ? undefined : yield* response.json;
        }
        const body = empty
          ? undefined
          : yield* Effect.orElseSucceed(response.json, () => undefined);
        return yield* new ApiError({ status: response.status, body, response });
      });
  const api = Object.fromEntries(
    (["get", "post", "put", "patch", "delete", "head"] as const).map((method) => [
      method,
      call(method),
    ]),
  );
  return { http, ...api } as unknown as FetchApi<Paths>;
}
