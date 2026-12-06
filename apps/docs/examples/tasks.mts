import { bootstrap } from "@efkit/app/host";
import { createToken, Module } from "@efkit/core";
import { Payload } from "@efkit/schema/tasks";
import { inProcessTasks, OnTask, UseTasks, type TaskContext, type TaskService } from "@efkit/tasks";
import { Deferred, Effect, Schema } from "effect";

const Greeting = Schema.Struct({ name: Schema.String });
const schemas = { greet: Greeting } as const;
const adapter = inProcessTasks<typeof schemas>();
const Tasks = createToken<TaskService<typeof schemas>>("tasks");
const completed = Deferred.makeUnsafe<void>();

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
class AppModule {}

const app = await bootstrap(AppModule);
try {
  await app.get(adapter.token).trigger("greet", { name: "Ada" });
  console.log("task accepted");
  await Effect.runPromise(Deferred.await(completed).pipe(Effect.timeout("5 seconds")));
  console.log("task complete");
} finally {
  await app.shutdown();
}
