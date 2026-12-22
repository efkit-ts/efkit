import { Context, Effect, Fiber, Layer, Stream, SubscriptionRef } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DialogOptions, DialogProps, DialogStoreShape } from "../src/index.js";
import { DialogService, DialogStore, dialogOf, shownDialog } from "../src/index.js";

/** Lets a call reach the view, which runs once the Effect is running. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Builds one page's dialog service from its Layer. */
async function service(): Promise<DialogStoreShape> {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const context = yield* Layer.build(DialogService.layer());
        return Context.get(context as unknown as Context.Context<DialogStore>, DialogStore);
      }),
    ),
  );
}

/** The browser's own dialogs, which record what they are asked. */
function browser() {
  const own = { alert: vi.fn(), confirm: vi.fn(() => true), prompt: vi.fn(() => "Ada") };
  vi.stubGlobal("window", own);
  return own;
}

/** Puts the page in the browser and gives its dialog service a view; `drawn` lists each dialog it shows. */
function rendered(svc: DialogStoreShape, options?: DialogOptions) {
  browser();
  const drawn: (DialogProps | undefined)[] = [];
  let last: DialogProps | undefined;
  const fiber = Effect.runFork(
    Stream.runForEach(SubscriptionRef.changes(svc.state), (state) =>
      Effect.sync(() => {
        const next = shownDialog(svc, state);
        if (next !== last) {
          last = next;
          drawn.push(next);
        }
      }),
    ),
  );
  const restore = svc.render({}, options);
  return {
    drawn,
    showing: () => shownDialog(svc, SubscriptionRef.getUnsafe(svc.state)),
    stop: () => {
      restore();
      Effect.runFork(Fiber.interrupt(fiber));
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DialogService", () => {
  it("answers with the browser's own dialog when no view is set, taking the message and default text", async () => {
    const own = browser();
    const svc = await service();
    const { alert, confirm, prompt } = dialogOf(svc);

    await Effect.runPromise(alert("Saved"));
    expect(await confirm("Delete?").promise()).toBe(true);
    expect(await prompt("Name?", { defaultText: "Ada" }).promise()).toBe("Ada");
    expect(own.alert).toHaveBeenCalledWith("Saved");
    expect(own.confirm).toHaveBeenCalledWith("Delete?");
    expect(own.prompt).toHaveBeenCalledWith("Name?", "Ada");
  });

  it("fails where there is no browser, instead of waiting for an answer", async () => {
    const svc = await service();
    const { alert } = dialogOf(svc);
    // Even with a view given: while the server renders, nothing could answer it.
    const restore = svc.render({});
    await expect(Effect.runPromise(alert("Saved"))).rejects.toThrow(
      /A dialog is asked in the browser/,
    );
    expect(SubscriptionRef.getUnsafe(svc.state).waiting).toEqual([]);
    restore();
  });

  it("keeps one SubscriptionRef for the view and the queue, restoring only the same view", async () => {
    const svc = await service();
    expect(SubscriptionRef.isSubscriptionRef(svc.state)).toBe(true);
    expect(SubscriptionRef.getUnsafe(svc.state).context).toBeUndefined();

    const first = {};
    const second = {};
    const restoreFirst = svc.render(first, { submitLabel: "Yes" });
    expect(SubscriptionRef.getUnsafe(svc.state).context).toEqual({
      view: first,
      options: { submitLabel: "Yes" },
    });

    const restoreSecond = svc.render(second);
    restoreFirst();
    expect(SubscriptionRef.getUnsafe(svc.state).context?.view).toBe(second);

    restoreSecond();
    expect(SubscriptionRef.getUnsafe(svc.state).context?.view).toBe(first);
    restoreFirst();
    expect(SubscriptionRef.getUnsafe(svc.state).context).toBeUndefined();
  });

  it("hands the view each dialog with what it says, and ends with its answer", async () => {
    const svc = await service();
    const { confirm } = dialogOf(svc);
    const { drawn, showing, stop } = rendered(svc);
    const confirmed = confirm("Delete?", { title: "Users" }).promise();
    await settle();
    expect(drawn).toEqual([
      {
        kind: "confirm",
        message: "Delete?",
        title: "Users",
        submitLabel: "OK",
        cancelLabel: "Cancel",
        onSubmit: expect.any(Function),
        onCancel: expect.any(Function),
      },
    ]);

    showing()!.onSubmit();
    await expect(confirmed).resolves.toBe(true);
    expect(showing()).toBeUndefined();
    stop();
  });

  it("lets the application say what every dialog says, and a call say otherwise", async () => {
    const svc = await service();
    const { confirm } = dialogOf(svc);
    const { showing, stop } = rendered(svc, { submitLabel: "Yes", cancelLabel: "No" });
    const asked = confirm("Delete?", { submitLabel: "Delete" }).promise();
    await settle();
    const dialog = showing()!;

    dialog.onCancel();
    await expect(asked).resolves.toBe(false);
    expect(dialog).toMatchObject({ submitLabel: "Delete", cancelLabel: "No" });
    stop();
  });

  it("ends a prompt with the text it submits, or with null when it is cancelled", async () => {
    const svc = await service();
    const { prompt } = dialogOf(svc);
    const { showing, stop } = rendered(svc);
    const entered = prompt("Name?", { defaultText: "Ada" }).promise();
    await settle();
    const dialog = showing()!;
    dialog.onSubmit("Grace");
    const cancelled = prompt("Name?").promise();
    await settle();
    showing()!.onCancel();

    await expect(entered).resolves.toBe("Grace");
    await expect(cancelled).resolves.toBeNull();
    expect(dialog).toMatchObject({ kind: "prompt", defaultText: "Ada" });
    stop();
  });

  it("ends an alert when it is dismissed, and gives it no cancel label", async () => {
    const svc = await service();
    const { alert } = dialogOf(svc);
    const { showing, stop } = rendered(svc);
    const told = alert("Saved").promise();
    await settle();
    const dialog = showing()!;
    expect(dialog).toMatchObject({ kind: "alert", message: "Saved", submitLabel: "OK" });
    expect(dialog).not.toHaveProperty("cancelLabel");

    dialog.onCancel();
    await expect(told).resolves.toBeUndefined();
    stop();
  });

  it("shows the next dialog once the one before it is answered, in order", async () => {
    const svc = await service();
    const { prompt } = dialogOf(svc);
    const { drawn, showing, stop } = rendered(svc);
    const first = prompt("First?").promise();
    const second = prompt("Second?").promise();
    await settle();
    expect(drawn).toHaveLength(1);

    showing()!.onSubmit("one");
    await expect(first).resolves.toBe("one");
    showing()!.onSubmit("two");
    await expect(second).resolves.toBe("two");
    expect(drawn.map((props) => props?.message)).toEqual(["First?", "Second?", undefined]);
    stop();
  });

  it("closes the dialog of a call that is interrupted before an answer", async () => {
    const svc = await service();
    const { confirm } = dialogOf(svc);
    const { showing, stop } = rendered(svc);
    const fiber = Effect.runFork(confirm("Delete?"));
    await settle();
    const dialog = showing()!;
    expect(dialog).toMatchObject({ kind: "confirm" });

    await Effect.runPromise(Fiber.interrupt(fiber));
    expect(showing()).toBeUndefined();
    // Nothing waits any more: an answer reaches nobody and throws nothing.
    expect(() => dialog.onSubmit()).not.toThrow();
    stop();
  });

  it("caches the props of each waiting dialog", async () => {
    const svc = await service();
    const { confirm } = dialogOf(svc);
    const { showing, stop } = rendered(svc);
    const asked = confirm("Delete?").promise();
    await settle();
    const state = SubscriptionRef.getUnsafe(svc.state);
    expect(shownDialog(svc, state)).toBe(showing());
    showing()!.onSubmit();
    await asked;
    stop();
  });

  it("yields its answer to an Effect", async () => {
    browser();
    const svc = await service();
    const { alert, confirm } = dialogOf(svc);
    const answer = await Effect.runPromise(
      Effect.gen(function* () {
        yield* alert("Saved");
        return yield* confirm("Delete?");
      }),
    );
    expect(answer).toBe(true);
  });

  it("answers with the browser's own dialog again once the view is removed", async () => {
    const svc = await service();
    const { confirm } = dialogOf(svc);
    const { stop } = rendered(svc);
    const own = browser();
    stop();

    expect(await confirm("Delete?").promise()).toBe(true);
    expect(own.confirm).toHaveBeenCalledWith("Delete?");
  });

  it("falls back to the browser's own dialog without a service", async () => {
    const own = browser();
    const { alert, confirm, prompt } = dialogOf();
    await Effect.runPromise(alert("Saved"));
    expect(await confirm("Delete?").promise()).toBe(true);
    expect(await prompt("Name?").promise()).toBe("Ada");
    expect(own.alert).toHaveBeenCalledWith("Saved");
    expect(own.confirm).toHaveBeenCalledWith("Delete?");
    expect(own.prompt).toHaveBeenCalledWith("Name?", undefined);
  });
});
