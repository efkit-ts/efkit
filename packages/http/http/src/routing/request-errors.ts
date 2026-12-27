import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus } from "@efkit/events";
import { CurrentLifecycle } from "@efkit/core";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HttpMiddleware from "effect/http/HttpMiddleware";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

type Request = HttpServerRequest.HttpServerRequest;
type Response = HttpServerResponse.HttpServerResponse;
const serverError = HttpServerResponse.empty({ status: 500 });
const reported = Context.Service<true>("@efkit/http/Reported");
const annotation = reported.context(true);

export class RequestErrors {
  readonly #matched = new WeakMap<object, ModuleClass | "endpoint">();

  constructor(private readonly bus: EventBus) {}

  match(request: Request, owner: ModuleClass | "endpoint") {
    this.#matched.set(request.source, owner);
  }

  #dispatch(request: Request, cause: Cause.Cause<unknown>, step: string) {
    const module = step === "route" ? undefined : this.#matched.get(request.source);
    if (module === "endpoint" || Cause.hasInterruptsOnly(cause)) {
      return Effect.void;
    }
    return this.bus.dispatchError(cause, {
      source: "http",
      module,
      step,
    });
  }

  #recover(request: Request, cause: Cause.Cause<unknown>, step: string) {
    return Effect.matchCauseEffect(this.#dispatch(request, cause, step), {
      onSuccess: (result) =>
        HttpServerResponse.isHttpServerResponse(result)
          ? Effect.succeed(result)
          : Effect.failCause(Cause.annotate(cause, annotation)),
      // Retain both failures but pin the wire response; never render a reporter's error.
      onFailure: (combined) =>
        Effect.failCause(
          Cause.annotate(Cause.combine(combined, Cause.die(serverError)), annotation),
        ),
    });
  }

  handle<E, R>(app: Effect.Effect<Response, E, R>) {
    return Effect.catchCause(app, (cause) =>
      Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) => {
        const stage = Context.getOrUndefined(Cause.annotations(cause), CurrentLifecycle)?.stage;
        const matched = stage !== "request" && this.#matched.has(request.source);
        return this.#recover(request, cause, matched ? "dispatch" : "route");
      }),
    );
  }

  readonly middleware = Object.assign(
    HttpMiddleware.make((sent) =>
      Effect.catchCause(sent, (cause) => {
        // toHandled re-raises application failures after rendering them.
        if (cause.reasons.some((reason) => reason.annotations.has(reported.key))) {
          return Effect.failCause(cause);
        }
        return Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) =>
          this.#recover(request, cause, "response"),
        );
      }),
    ),
    {
      // Optional adapter hook for the native write and the later request-scope close.
      onResponseError: (request: Request, cause: Cause.Cause<unknown>, step: string) =>
        this.#dispatch(request, cause, step),
    },
  );
}
