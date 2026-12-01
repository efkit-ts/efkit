import type { Effect } from "effect";
import type { HttpClient, HttpClientError } from "effect/http";
import type { ApiError } from "../api/api-error.js";

/** The HTTP methods the typed client supports. */
export type ApiMethod = "get" | "post" | "put" | "patch" | "delete";

/**
 * What a `Paths` interface declares for one operation, and the shape the client reads:
 *
 * ```ts
 * interface Paths {
 *   "/orders/{id}": {
 *     get: {
 *       request: { path: { id: string }; query?: { expand?: boolean } };
 *       responses: { "200": Order; "404": Problem };
 *     };
 *     patch: { request: { path: { id: string }; body?: OrderPatch }; responses: { "200": Order } };
 *   };
 * }
 * ```
 *
 * `request` holds `path`, `query`, `headers` and `body`, each present only when the operation has
 * it; a key is optional when the call may leave it out. `responses` maps a status to its JSON body.
 * `generateApiPaths` writes this from an OpenAPI document.
 */
export interface ApiOperation {
  readonly request?: {
    readonly path?: object;
    readonly query?: object;
    readonly headers?: object;
    readonly body?: unknown;
  };
  readonly responses: object;
}

/** The paths of `Paths` that declare `Method`. */
export type PathsWithMethod<Paths, Method extends ApiMethod> = {
  [Path in keyof Paths]: Paths[Path] extends { [Name in Method]: ApiOperation } ? Path : never;
}[keyof Paths] &
  string;

type OperationOf<Paths, Path extends keyof Paths, Method extends ApiMethod> = Paths[Path] extends {
  [Name in Method]: infer Operation;
}
  ? Operation
  : never;

type IsNever<Value> = [Value] extends [never] ? true : false;

type RequestOf<Operation> = Operation extends { request?: infer Request } ? Request : never;

type Part<
  Operation,
  Key extends "path" | "query" | "headers" | "body",
> = Key extends keyof RequestOf<Operation> ? NonNullable<RequestOf<Operation>[Key]> : never;

/** The path and query parameters, flattened into one object. */
type Params<Operation> =
  IsNever<Part<Operation, "path">> extends true
    ? Part<Operation, "query">
    : IsNever<Part<Operation, "query">> extends true
      ? Part<Operation, "path">
      : Part<Operation, "path"> & Part<Operation, "query">;

type AllOptional<Value> = Record<never, never> extends Value ? true : false;

type NeedsParams<Operation> =
  IsNever<Params<Operation>> extends true
    ? false
    : AllOptional<Params<Operation>> extends true
      ? false
      : true;

type Headers<Operation> = Part<Operation, "headers">;

type NeedsOptions<Operation> =
  IsNever<Headers<Operation>> extends true
    ? false
    : AllOptional<Headers<Operation>> extends true
      ? false
      : true;

type BodyRequired<Operation> = RequestOf<Operation> extends { body: unknown } ? true : false;

type BodyOf<Operation> =
  IsNever<Part<Operation, "body">> extends true ? undefined : Part<Operation, "body">;

type ParamsArgument<Operation> =
  IsNever<Params<Operation>> extends true
    ? undefined
    : Params<Operation> | (NeedsParams<Operation> extends true ? never : undefined);

/** Per-call options: the headers the operation declares, or any headers when it declares none. */
export interface ApiCallOptions<Headers = Readonly<Record<string, string>>> {
  readonly headers?: Headers;
}

type OptionsOf<Operation> =
  IsNever<Headers<Operation>> extends true ? ApiCallOptions : ApiCallOptions<Headers<Operation>>;

type OptionsTail<Operation> =
  NeedsOptions<Operation> extends true
    ? [options: OptionsOf<Operation> & { readonly headers: Headers<Operation> }]
    : [options?: OptionsOf<Operation>];

type ParamsAndOptions<Operation> =
  NeedsParams<Operation> extends true
    ? [params: ParamsArgument<Operation>, ...OptionsTail<Operation>]
    : NeedsOptions<Operation> extends true
      ? [params: ParamsArgument<Operation>, ...OptionsTail<Operation>]
      : [params?: ParamsArgument<Operation>, options?: OptionsOf<Operation>];

/**
 * The arguments after the path: `params` (path and query together), then, for `post`, `put` and
 * `patch`, the `body`, then per-call `options`. Each is required exactly when the operation says so.
 */
type Arguments<Operation, Method extends ApiMethod> = Method extends "post" | "put" | "patch"
  ? BodyRequired<Operation> extends true
    ? [params: ParamsArgument<Operation>, body: BodyOf<Operation>, ...OptionsTail<Operation>]
    : NeedsOptions<Operation> extends true
      ? [
          params: ParamsArgument<Operation>,
          body: BodyOf<Operation> | undefined,
          ...OptionsTail<Operation>,
        ]
      : NeedsParams<Operation> extends true
        ? [
            params: ParamsArgument<Operation>,
            body?: BodyOf<Operation>,
            options?: OptionsOf<Operation>,
          ]
        : [
            params?: ParamsArgument<Operation>,
            body?: BodyOf<Operation>,
            options?: OptionsOf<Operation>,
          ]
  : ParamsAndOptions<Operation>;

type ResponsesOf<Operation> = Operation extends { responses: infer Responses } ? Responses : never;

type SuccessKey<Responses> = Extract<keyof Responses, `2${string}`>;

/** The body of the declared 2xx responses, or of `default` when there is none. */
export type ApiSuccess<Operation> =
  ResponsesOf<Operation> extends infer Responses
    ? IsNever<SuccessKey<Responses>> extends true
      ? "default" extends keyof Responses
        ? Responses["default"]
        : unknown
      : Responses[SuccessKey<Responses>]
    : never;

/** The declared non-2xx responses, each as an `ApiError` carrying its status and typed body. */
export type ApiFailure<Operation> =
  ResponsesOf<Operation> extends infer Responses
    ? {
        [Status in Exclude<keyof Responses, SuccessKey<Responses>> & string]: ApiError & {
          readonly status: Status extends `${infer Code extends number}` ? Code : number;
          readonly body: Responses[Status & keyof Responses];
        };
      }[Exclude<keyof Responses, SuccessKey<Responses>> & string]
    : never;

type ApiResult<Success, Failure> = Effect.Effect<
  Success,
  HttpClientError.HttpClientError | Failure
>;

/** What a call without a `Paths` interface accepts: any path, any parameters, any JSON body. */
type LooseApi = {
  readonly [Method in ApiMethod]: Method extends "post" | "put" | "patch"
    ? (
        path: string,
        params?: Readonly<Record<string, unknown>>,
        body?: unknown,
        options?: ApiCallOptions,
      ) => ApiResult<unknown, ApiError>
    : (
        path: string,
        params?: Readonly<Record<string, unknown>>,
        options?: ApiCallOptions,
      ) => ApiResult<unknown, ApiError>;
};

type TypedApi<Paths> = {
  readonly [Method in ApiMethod]: <Path extends PathsWithMethod<Paths, Method>>(
    path: Path,
    ...args: Arguments<OperationOf<Paths, Path, Method>, Method>
  ) => ApiResult<
    ApiSuccess<OperationOf<Paths, Path, Method>>,
    ApiFailure<OperationOf<Paths, Path, Method>>
  >;
};

/**
 * A client typed by a `Paths` interface (see `ApiOperation`): one function per method, whose path,
 * parameters, body, result and declared errors all come from it. Without `Paths` (`FetchApi` or
 * `fetchApi()` with no type argument) it accepts any path and returns `unknown`, so the same client
 * works untyped and can be typed later by adding the interface.
 */
export type FetchApi<Paths = unknown> = {
  /** The underlying `HttpClient`, with the client lifecycle applied, for requests `Paths` does not describe. */
  readonly http: HttpClient.HttpClient;
} & (unknown extends Paths ? LooseApi : TypedApi<Paths>);
