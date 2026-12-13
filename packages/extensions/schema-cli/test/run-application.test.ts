import { Module } from "@efkit/core";
import { Cause, Deferred, Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import { runApplication } from "./run-application.test-helper.js";

describe("scoped application test runner", () => {
  it.each(["startup", "body", "promise body", "effect body", "shutdown"] as const)(
    "preserves the original %s failure",
    async (stage) => {
      const failure = new Error(stage);
      let executed = false;
      let disposed = false;
      @Module()
      class Root {
        onStartupStart() {
          if (stage === "startup") {
            throw failure;
          }
        }

        onShutdownDispose() {
          disposed = true;
          if (stage === "shutdown") {
            throw failure;
          }
        }
      }
      const body = Effect.sync(() => {
        executed = true;
        if (stage === "body") {
          throw failure;
        }
      }).pipe(
        Effect.andThen(
          stage === "promise body"
            ? Effect.promise(() => Promise.reject(failure))
            : stage === "effect body"
              ? Effect.fail(failure)
              : Effect.void,
        ),
      );
      const exit = await Effect.runPromiseExit(
        runApplication(Root, body, { app: { logger: { level: "None" } } }).pipe(
          Effect.timeout("2 seconds"),
        ),
      );
      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        expect(Cause.squash(exit.cause)).toBe(failure);
        expect(exit.cause.reasons.filter((reason) => reason._tag !== "Interrupt")).toHaveLength(1);
      }
      expect(executed).toBe(stage !== "startup");
      expect(disposed).toBe(true);
    },
  );

  it("waits for body work and disposal while accepting pure interruption", async () => {
    const disposed = Deferred.makeUnsafe<void>();
    @Module()
    class Root {
      onShutdownDispose() {
        return Deferred.succeed(disposed, undefined);
      }
    }
    const body: string[] = [];
    await Effect.runPromise(
      runApplication(
        Root,
        Effect.yieldNow.pipe(Effect.andThen(Effect.sync(() => void body.push("executed")))),
        { app: { logger: { level: "None" } } },
      ),
    );
    expect(body).toEqual(["executed"]);
    expect(Effect.runSync(Deferred.isDone(disposed))).toBe(true);
  });
});
