import { Effect, Fiber } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DialogOptions, DialogProps } from "../src/index.js";
import { dialogs, renderDialog, useDialog } from "../src/index.js";

const { alert, confirm, prompt } = useDialog();

/** Lets a call reach the view, which runs once the Effect is running. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The browser's own dialogs, which record what they are asked. */
function browser() {
  const own = { alert: vi.fn(), confirm: vi.fn(() => true), prompt: vi.fn(() => "Ada") };
  vi.stubGlobal("window", own);
  return own;
}

/** Puts the page in the browser and gives the dialogs a view, which reads them from `dialogs.shown`; `drawn` lists each one after the first read, which says that none is waiting. */
function rendered(options?: DialogOptions) {
  browser();
  const { registry } = dialogs;
  const drawn: (DialogProps | undefined)[] = [];
  let first = true;
  const forget = registry.subscribe(
    dialogs.shown,
    (props) => {
      if (first) {
        first = false;
      } else {
        drawn.push(props);
      }
    },
    { immediate: true },
  );
  const restore = renderDialog({}, options);
  return {
    drawn,
    showing: () => registry.get(dialogs.shown)!,
    stop: () => {
      restore();
      forget();
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useDialog", () => {
  it("answers with the browser's own dialog, which takes the message and the default text", async () => {
    const own = browser();

    await Effect.runPromise(alert("Saved"));
    expect(await confirm("Delete?").promise()).toBe(true);
    expect(await prompt("Name?", { defaultText: "Ada" }).promise()).toBe("Ada");
    expect(own.alert).toHaveBeenCalledWith("Saved");
    expect(own.confirm).toHaveBeenCalledWith("Delete?");
    expect(own.prompt).toHaveBeenCalledWith("Name?", "Ada");
  });

  it("fails where there is no browser, instead of waiting for an answer", async () => {
    // Even with a view given: while the server renders, nothing could answer it.
    const restore = renderDialog({});
    await expect(Effect.runPromise(alert("Saved"))).rejects.toThrow(
      /A dialog is asked in the browser/,
    );
    expect(dialogs.registry.get(dialogs.waiting)).toEqual([]);
    restore();
  });

  it("keeps the view and the options in the context, as long as the view is given", () => {
    expect(dialogs.registry.get(dialogs.context)).toBeUndefined();
    const { stop } = rendered({ submitLabel: "Yes" });
    expect(dialogs.registry.get(dialogs.context)).toEqual({
      view: {},
      options: { submitLabel: "Yes" },
    });

    stop();
    expect(dialogs.registry.get(dialogs.context)).toBeUndefined();
  });

  it("hands the view each dialog with what it says, and ends with its answer", async () => {
    const { drawn, showing, stop } = rendered();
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

    showing().onSubmit();
    await expect(confirmed).resolves.toBe(true);
    expect(showing()).toBeUndefined();
    stop();
  });

  it("lets the application say what every dialog says, and a call say otherwise", async () => {
    const { showing, stop } = rendered({ submitLabel: "Yes", cancelLabel: "No" });
    const asked = confirm("Delete?", { submitLabel: "Delete" }).promise();
    await settle();
    const dialog = showing();

    dialog.onCancel();
    await expect(asked).resolves.toBe(false);
    expect(dialog).toMatchObject({ submitLabel: "Delete", cancelLabel: "No" });
    stop();
  });

  it("ends a prompt with the text it submits, or with null when it is cancelled", async () => {
    const { showing, stop } = rendered();
    const entered = prompt("Name?", { defaultText: "Ada" }).promise();
    await settle();
    const dialog = showing();
    dialog.onSubmit("Grace");
    const cancelled = prompt("Name?").promise();
    await settle();
    showing().onCancel();

    await expect(entered).resolves.toBe("Grace");
    await expect(cancelled).resolves.toBeNull();
    expect(dialog).toMatchObject({ kind: "prompt", defaultText: "Ada" });
    stop();
  });

  it("ends an alert when it is dismissed, and gives it no cancel label", async () => {
    const { showing, stop } = rendered();
    const told = alert("Saved").promise();
    await settle();
    const dialog = showing();
    expect(dialog).toMatchObject({ kind: "alert", message: "Saved", submitLabel: "OK" });
    expect(dialog).not.toHaveProperty("cancelLabel");

    dialog.onCancel();
    await expect(told).resolves.toBeUndefined();
    stop();
  });

  it("shows the next dialog once the one before it is answered", async () => {
    const { drawn, showing, stop } = rendered();
    const first = prompt("First?").promise();
    const second = prompt("Second?").promise();
    await settle();
    expect(drawn).toHaveLength(1);

    showing().onSubmit("one");
    await expect(first).resolves.toBe("one");
    showing().onSubmit("two");
    await expect(second).resolves.toBe("two");
    expect(drawn.map((props) => props?.message)).toEqual(["First?", "Second?", undefined]);
    stop();
  });

  it("closes the dialog of a call that is interrupted before an answer", async () => {
    const { showing, stop } = rendered();
    const fiber = Effect.runFork(confirm("Delete?"));
    await settle();
    expect(showing()).toMatchObject({ kind: "confirm" });

    await Effect.runPromise(Fiber.interrupt(fiber));
    expect(showing()).toBeUndefined();
    // Nothing waits any more: an answer reaches nobody and throws nothing.
    expect(() => showing()?.onSubmit()).not.toThrow();
    stop();
  });

  it("yields its answer to an Effect", async () => {
    browser();

    const answer = await Effect.runPromise(
      Effect.gen(function* () {
        yield* alert("Saved");
        return yield* confirm("Delete?");
      }),
    );
    expect(answer).toBe(true);
  });

  it("answers with the browser's own dialog again once the view is removed", async () => {
    const { stop } = rendered();
    const own = browser();
    stop();

    expect(await confirm("Delete?").promise()).toBe(true);
    expect(own.confirm).toHaveBeenCalledWith("Delete?");
  });
});
