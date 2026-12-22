import type { Api, ApiMethod, ApiRequest } from "../types/api.js";
import { apiRequestRegistry } from "./api-request-registry.js";

type Params = Readonly<Record<string, unknown>>;

interface CallOptions {
  readonly headers?: Readonly<Record<string, unknown>>;
}

function scalar(value: unknown, what: string): string {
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
function queryString(query: Params): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item === undefined) {
        continue;
      }
      search.append(name, scalar(item, `Query parameter ${name}`));
    }
  }
  return search.toString();
}

function headersOf(options: CallOptions | undefined): Readonly<Record<string, string>> | undefined {
  const headers = Object.entries(options?.headers ?? {}).filter(([, value]) => value !== undefined);
  if (headers.length === 0) {
    return undefined;
  }
  return Object.fromEntries(
    headers.map(([name, value]) => [name, scalar(value, `Header ${name}`)]),
  );
}

const methods = {
  get: "GET",
  post: "POST",
  put: "PUT",
  patch: "PATCH",
  delete: "DELETE",
} as const satisfies Record<ApiMethod, ApiRequest<unknown, unknown>["method"]>;

/**
 * Builds a pure request builder typed by an OpenAPI-generated `Paths` interface. Every call
 * returns a relative `ApiRequest` immediately; it performs no fetch, parsing or validation.
 */
export function createApi<Paths = unknown>(): Api<Paths> {
  const call =
    (method: ApiMethod) =>
    (template: string, params: Params = {}, ...rest: unknown[]) => {
      const hasBody = method === "post" || method === "put" || method === "patch";
      const body = hasBody ? rest[0] : undefined;
      const options = (hasBody ? rest[1] : rest[0]) as CallOptions | undefined;
      const { path, query } = expand(template, params);
      const search = queryString(query);
      const headers = headersOf(options);
      const separator = path.includes("?")
        ? path.endsWith("?") || path.endsWith("&")
          ? ""
          : "&"
        : "?";
      const request = {
        method: methods[method],
        url: search === "" ? path : `${path}${separator}${search}`,
        ...(headers === undefined ? {} : { headers }),
        ...(body === undefined ? {} : { body }),
      };
      apiRequestRegistry.add(request);
      return request;
    };
  return {
    get: call("get"),
    post: call("post"),
    put: call("put"),
    patch: call("patch"),
    delete: call("delete"),
  } as unknown as Api<Paths>;
}
