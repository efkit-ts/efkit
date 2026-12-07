import { createApplication } from "@efkit/app";
import { Module, type ModuleContext } from "@efkit/core";
import {
  EventBus,
  Middleware,
  On,
  OnError,
  OnStage,
  UseEvents,
  type EventContext,
  type EventErrorContext,
  type EventLifecycle,
} from "@efkit/events";
import { Effect } from "effect";

const lifecycle = {
  before: ["validate"],
  after: ["result"],
} as const satisfies EventLifecycle;
const trace: string[] = [];
const failure = new Error("failed work");

@Middleware()
class Audit {
  @OnStage(lifecycle, "validate", { priority: 10 })
  first() {
    trace.push("first");
  }

  @OnStage(lifecycle, "validate")
  second() {
    trace.push("second");
  }

  @OnStage(lifecycle, "result")
  result(context: EventContext) {
    trace.push("result");
    context.result = `${String(context.result)}!`;
  }
}

@On("greet")
class Greet {
  handle() {
    trace.push("handle");
    return "hello";
  }
}

@On("fail")
class Fail {
  handle() {
    throw failure;
  }
}

@OnError(Error)
class Report {
  handle(context: EventErrorContext) {
    if (!(context.input instanceof Error)) {
      throw new TypeError("Expected an Error");
    }
    trace.push(`reported: ${context.input.message}`);
  }
}

@Module()
@UseEvents({ handlers: [Greet, Fail], middleware: [Audit], errorHandlers: [Report], lifecycle })
class AppModule {
  async onApplicationExecute(module: ModuleContext) {
    const bus = module.get(EventBus);
    const result = await bus.dispatch("greet");
    try {
      await bus.dispatch("fail");
      throw new Error("Expected dispatch to fail");
    } catch (error) {
      if (error !== failure) {
        throw error;
      }
      trace.push(`caught: ${failure.message}`);
    }
    console.log(`result: ${result}`);
    console.log(`stages: ${trace.join(" > ")}`);
  }
}

await Effect.runPromise(createApplication(AppModule));
