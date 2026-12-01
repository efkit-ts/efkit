import type { Effect } from "effect";
import type { HttpClient, HttpClientError } from "effect/http";
import type { ApiError } from "../api/api-error.js";

export type ApiMethod = "get" | "post" | "put" | "patch" | "delete" | "head";

/** The paths of an `openapi-typescript` `paths` interface that declare `Method`. */
export type PathsWithMethod<Paths, Method extends ApiMethod> = {
  [Path in keyof Paths]: Paths[Path] extends { [Name in Method]: object } ? Path : never;
}[keyof Paths] &
  string;

type OperationOf<Paths, Path extends keyof Paths, Method extends ApiMethod> = Paths[Path] extends {
  [Name in Method]: infer Operation;
}
  ? Operation
  : never;

type Section<Operation, Part extends "path" | "query" | "header"> = Operation extends {
  parameters: infer Parameters;
}
  ? Part extends keyof Parameters
    ? NonNullable<Parameters[Part]>
    : never
  : never;

type Slot<Name extends string, Value> = [Value] extends [never]
  ? unknown
  : Record<never, never> extends Value
    ? { readonly [Key in Name]?: Value }
    : { readonly [Key in Name]: Value };

type JsonBody<Operation> = Operation extends { requestBody?: infer Body }
  ? [NonNullable<Body>] extends [never]
    ? never
    : NonNullable<Body> extends { content: { "application/json": infer Json } }
      ? Json
      : never
  : never;

type BodySlot<Operation> = [JsonBody<Operation>] extends [never]
  ? unknown
  : Operation extends { requestBody: unknown }
    ? { readonly body: JsonBody<Operation> }
    : { readonly body?: JsonBody<Operation> };

/** What a call must or may pass, as the spec declares it: `path`, `query`, `headers` and a JSON `body`. */
export type ApiRequestOptions<Operation> = Slot<"path", Section<Operation, "path">> &
  Slot<"query", Section<Operation, "query">> &
  Slot<"headers", Section<Operation, "header">> &
  BodySlot<Operation>;

type Arguments<Operation> =
  Record<never, never> extends ApiRequestOptions<Operation>
    ? [options?: ApiRequestOptions<Operation>]
    : [options: ApiRequestOptions<Operation>];

type Responses<Operation> = Operation extends { responses: infer Responses } ? Responses : never;

type Content<Response> = Response extends { content: { "application/json": infer Json } }
  ? Json
  : undefined;

type IsSuccess<Status> = `${Status & (string | number)}` extends `2${string}` ? true : false;

/** The JSON body of the declared 2xx responses. */
export type ApiSuccess<Operation> = {
  [Status in keyof Responses<Operation>]: IsSuccess<Status> extends true
    ? Content<Responses<Operation>[Status]>
    : never;
}[keyof Responses<Operation>];

/** The declared non-2xx responses, each as an `ApiError` carrying its status and typed body. */
export type ApiFailure<Operation> = {
  [Status in keyof Responses<Operation>]: IsSuccess<Status> extends true
    ? never
    : ApiError & {
        readonly status: Status extends number ? Status : number;
        readonly body: Content<Responses<Operation>[Status]>;
      };
}[keyof Responses<Operation>];

/**
 * A client typed by an `openapi-typescript` `paths` interface: one function per method, whose path,
 * parameters, body, result and declared errors all come from the spec.
 */
export type FetchApi<Paths> = {
  /** The underlying `HttpClient`, with the client lifecycle applied, for requests the spec does not describe. */
  readonly http: HttpClient.HttpClient;
} & {
  readonly [Method in ApiMethod]: <Path extends PathsWithMethod<Paths, Method>>(
    path: Path,
    ...options: Arguments<OperationOf<Paths, Path, Method>>
  ) => Effect.Effect<
    ApiSuccess<OperationOf<Paths, Path, Method>>,
    HttpClientError.HttpClientError | ApiFailure<OperationOf<Paths, Path, Method>>
  >;
};
