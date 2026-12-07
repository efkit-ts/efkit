import { createApplication } from "@efkit/app";
import { createToken, Module, type ModuleContext } from "@efkit/core";
import { Payload } from "@efkit/schema/tasks";
import { inProcessTasks, OnTask, UseTasks, type TaskContext, type TaskService } from "@efkit/tasks";
import { Deferred, Effect, Schema } from "effect";

const Greeting = Schema.Struct({ name: Schema.String });
const schemas = { greet: Greeting } as const;
const adapter = inProcessTasks<typeof schemas>();
const Tasks = createToken<TaskService<typeof schemas>>("tasks");
const completed = Deferred.makeUnsafe<void>();
const done = Deferred.makeUnsafe<void>();

@OnTask("greet")
@Payload(Greeting)
class Greet {
  *handle(context: TaskContext<typeof Greeting>) {
    console.log(`handled: Hello, ${context.payload.name}!`);
    yield* Deferred.succeed(completed, undefined);
  }
}

@Module()
@UseTasks({ adapter, token: Tasks, handlers: [Greet], schemas })
class AppModule {
  *onApplicationExecute(module: ModuleContext) {
    yield* Effect.promise(() => module.get(adapter.token).trigger("greet", { name: "Ada" }));
    console.log("task accepted");
    yield* Deferred.await(completed).pipe(Effect.timeout("5 seconds"));
    console.log("task complete");
    yield* Deferred.succeed(done, undefined);
  }
}

await Effect.runPromise(Effect.raceFirst(createApplication(AppModule), Deferred.await(done)));
