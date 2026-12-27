import type { Environment } from "@efkit/ui-platform-react/hydration";
import { LevelEnvironment, createClientEnvironment } from "@efkit/ui-platform-react/hydration";
import { DialogHost, DialogService, DialogView } from "@efkit/ui-react/dialog";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { DialogDemo } from "../../src/modules/site/components/dialog.tsx";

/** Lets React flush its renders and effects, and a call reach the host. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

let root: Root | undefined;
let environment: (Environment & { dispose(): Promise<void> }) | undefined;
afterEach(async () => {
  root?.unmount();
  root = undefined;
  await environment?.dispose();
  environment = undefined;
  document.body.innerHTML = "";
});

/** Puts the browser on the dialog page, as the root layout renders it. */
async function open(): Promise<void> {
  const created = await createClientEnvironment(DialogService.layer());
  environment = created;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  root.render(
    createElement(
      LevelEnvironment,
      { value: created },
      createElement(DialogHost, { view: DialogView }),
      createElement(DialogDemo),
    ),
  );
}

/** The page shows the dialog in a portal over the page, so the document holds it, not the root. */
const element = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector);
const text = (selector: string) => element(selector)?.textContent ?? null;
const click = (selector: string) =>
  element(selector)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

describe("the dialog example", () => {
  it("shows nothing until a dialog is asked, then what the call said, over the page", async () => {
    await open();
    await settle();
    expect(element(".efkit-dialog")).toBeNull();

    click(".ask-confirm");
    await settle();
    expect(text(".efkit-dialog p")).toBe("Delete this draft?");
    expect(text(".efkit-dialog-submit")).toBe("OK");
    expect(text(".efkit-dialog-cancel")).toBe("Cancel");
  });

  it("ends the call with the dialog's answer", async () => {
    await open();
    await settle();
    click(".ask-confirm");
    await settle();

    click(".efkit-dialog-submit");
    await settle();
    expect(text(".dialog-answer")).toBe("Confirmed.");
    expect(element(".efkit-dialog")).toBeNull();

    click(".ask-confirm");
    await settle();
    click(".efkit-dialog-cancel");
    await settle();
    expect(text(".dialog-answer")).toBe("Cancelled.");
  });

  it("gives a prompt its default text and ends it with what was typed, or with null", async () => {
    await open();
    await settle();
    click(".ask-prompt");
    await settle();
    const input = element<HTMLInputElement>(".efkit-dialog-input")!;
    expect(input.value).toBe("Untitled");

    // React reads an input through the native setter and the `input` event, as a keystroke does.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Draft");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    click(".efkit-dialog-submit");
    await settle();
    expect(text(".dialog-answer")).toBe('Named "Draft".');

    click(".ask-prompt");
    await settle();
    click(".efkit-dialog-cancel");
    await settle();
    expect(text(".dialog-answer")).toBe("Cancelled.");
  });

  it("asks two dialogs in turn from one Effect", async () => {
    await open();
    await settle();
    click(".ask-sequence");
    await settle();
    expect(text(".efkit-dialog p")).toBe("Two dialogs follow.");
    expect(element(".efkit-dialog-cancel")).toBeNull();

    click(".efkit-dialog-submit");
    await settle();
    expect(text(".efkit-dialog p")).toBe("Continue?");
    click(".efkit-dialog-submit");
    await settle();
    expect(text(".dialog-answer")).toBe("Continued.");
    expect(element(".efkit-dialog")).toBeNull();
  });
});
