import { dialogs, renderDialog, useDialog, DialogHost, DialogView } from "@efkit/ui-react";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Ask } from "./fixtures/ask.tsx";

/** Lets React flush its renders and effects, and a call reach the host. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

let root: Root | undefined;
let restore: (() => void) | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  restore?.();
  restore = undefined;
  document.body.innerHTML = "";
  dialogs.registry.set(dialogs.waiting, []);
});

/** Puts the host on the page, as the root layout does. */
function mount(): void {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  root.render(createElement(DialogHost));
}

const element = (selector: string) => document.querySelector(selector);
const text = (selector: string) => element(selector)?.textContent ?? null;
const click = (selector: string) =>
  element(selector)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

describe("DialogHost", () => {
  it("shows nothing until a dialog is asked, then the package's dialog over the page", async () => {
    mount();
    await settle();
    expect(element(".efkit-dialog")).toBeNull();
    expect(dialogs.registry.get(dialogs.context)?.view).toBe(DialogView);

    const answer = useDialog().confirm("Delete this draft?").promise();
    await settle();
    expect(text(".efkit-dialog p")).toBe("Delete this draft?");
    expect(text(".efkit-dialog-submit")).toBe("OK");
    expect(text(".efkit-dialog-cancel")).toBe("Cancel");

    click(".efkit-dialog-submit");
    expect(await answer).toBe(true);
    await settle();
    expect(element(".efkit-dialog")).toBeNull();
  });

  it("draws the dialog the application gave, with the options it gave", async () => {
    restore = renderDialog(Ask, { submitLabel: "Yes", cancelLabel: "No" });
    mount();
    await settle();
    const answer = useDialog().confirm("Continue?").promise();
    await settle();
    expect(element(".efkit-dialog")).toBeNull();
    expect(text(".ask p")).toBe("Continue?");
    expect(text(".ask-yes")).toBe("Yes");

    click(".ask-yes");
    expect(await answer).toBe(true);
  });

  it("gives its dialog for as long as it is mounted", async () => {
    mount();
    await settle();
    expect(dialogs.registry.get(dialogs.context)?.view).toBe(DialogView);

    root!.unmount();
    root = undefined;
    await settle();
    expect(dialogs.registry.get(dialogs.context)).toBeUndefined();
  });
});
