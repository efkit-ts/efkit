import type { Effect } from "effect";
import type { CacheError } from "../errors/cache-error.js";
import type { CacheKind } from "./cache.js";

type IsAny<T> = 0 extends 1 & T ? true : false;

type Verdict<
  Method,
  Args extends readonly unknown[],
  A,
  Kind extends CacheKind,
  E,
  R,
> = Method extends (...args: infer Parameters) => infer Result
  ? IsAny<Result> extends true
    ? "invalid result"
    : [Readonly<Parameters>] extends [Readonly<Args>]
      ? [Readonly<Args>] extends [Readonly<Parameters>]
        ? Kind extends "promise"
          ? Result extends Promise<infer Value>
            ? [Value] extends [A]
              ? true
              : "result"
            : "kind"
          : Result extends Effect.Effect<infer Value, infer Error, infer Services>
            ? IsAny<Error> extends true
              ? "invalid error"
              : unknown extends Error
                ? "invalid error"
                : [Value] extends [A]
                  ? [Error] extends [E | CacheError]
                    ? CacheError extends Error
                      ? [Services] extends [R]
                        ? true
                        : "services"
                      : "missing CacheError"
                    : "error"
                  : "result"
            : "kind"
        : "arguments"
      : "arguments"
  : "method";

export type CacheableConstraint<
  Method,
  Args extends readonly unknown[],
  A,
  Kind extends CacheKind,
  E,
  R,
> =
  Verdict<Method, Args, A, Kind, E, R> extends true
    ? unknown
    : { readonly "@Cacheable rejected": Verdict<Method, Args, A, Kind, E, R> };
