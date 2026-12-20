import { DialogHost, DialogView, dialogs, renderDialog, useDialog } from "@efkit/ui-ripple";
import { mount } from "ripple";
import { afterEach, describe, expect, it } from "vitest";
import { Ask } from "./fixtures/ask.tsrx";

/** Lets Ripple flush its renders and effects, and a call reach the host. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

let unmount: (() => void) | undefined;
let restore: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  restore?.();
  restore = undefined;
  document.body.innerHTML = "";
  dialogs.registry.set(dialogs.waiting, []);
});

/** Puts the host on the page, as the root layout does. */
function mountHost(): void {
  const target = document.body.appendChild(document.createElement("div"));
  unmount = mount(DialogHost, { target });
}

const element = (selector: string) => document.querySelector(selector);
const text = (selector: string) => element(selector)?.textContent ?? null;
const click = (selector: string) =>
  element(selector)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

describe("DialogHost", () => {
  it("shows nothing until a dialog is asked, then the package's dialog over the page", async () => {
    mountHost();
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
    mountHost();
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
    mountHost();
    await settle();
    expect(dialogs.registry.get(dialogs.context)?.view).toBe(DialogView);

    unmount!();
    unmount = undefined;
    await settle();
    expect(dialogs.registry.get(dialogs.context)).toBeUndefined();
  });
});
