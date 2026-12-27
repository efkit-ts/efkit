import type { Environment } from "@efkit/ui-platform-ripple/hydration";
import type { Dialog } from "@efkit/ui-ripple/dialog";
import { createClientEnvironment } from "@efkit/ui-platform-ripple/hydration";
import { DialogService, DialogStore, DialogView, NativeDialog } from "@efkit/ui-ripple/dialog";
import { mount } from "ripple";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Ask } from "./fixtures/ask.tsrx";
import { CaptureIn, DialogHostIn, RenderAskIn, capturedDialog } from "./fixtures/dialog-host.tsrx";

/** Lets Ripple flush its renders and effects, and a call reach the host. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

let unmount: (() => void) | undefined;
let environment: (Environment & { dispose(): Promise<void> }) | undefined;
let dialogs: Dialog;
afterEach(async () => {
  unmount?.();
  unmount = undefined;
  await environment?.dispose();
  environment = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

/** Puts the browser on a page with one dialog service. */
async function page() {
  const created = await createClientEnvironment(DialogService.layer());
  environment = created;
  const service = created.resolve(DialogStore)!;
  dialogs = created.resolve(DialogService)!;
  return service;
}

/** Mounts a fixture under the page environment. */
function mountIn(
  component: Parameters<typeof mount>[0],
  props: Record<string, unknown> = {},
): void {
  const target = document.body.appendChild(document.createElement("div"));
  unmount = mount(component, { target, props });
}

const element = (selector: string) => document.querySelector(selector);
const text = (selector: string) => element(selector)?.textContent ?? null;
const click = (selector: string) =>
  element(selector)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

describe("DialogHost", () => {
  it("uses the browser's own dialog by default when no view is given", async () => {
    const service = await page();
    mountIn(DialogHostIn, { environment });
    await settle();
    const own = { alert: vi.fn(), confirm: vi.fn(() => true), prompt: vi.fn(() => "Ada") };
    vi.stubGlobal("window", own);
    expect(element(".efkit-dialog")).toBeNull();
    expect(service.state.value.context?.view).toBe(NativeDialog);

    const answer = dialogs.confirm("Delete this draft?").promise();
    expect(await answer).toBe(true);
    expect(own.confirm).toHaveBeenCalledWith("Delete this draft?");
    await settle();
    expect(element(".efkit-dialog")).toBeNull();
  });

  it("draws the package's DialogView when the application passes it", async () => {
    await page();
    mountIn(DialogHostIn, { environment, view: DialogView });
    await settle();
    const answer = dialogs.confirm("Delete this draft?").promise();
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
    await page();
    mountIn(DialogHostIn, {
      environment,
      view: Ask,
      options: { submitLabel: "Yes", cancelLabel: "No" },
    });
    await settle();
    const answer = dialogs.confirm("Continue?").promise();
    await settle();
    expect(element(".efkit-dialog")).toBeNull();
    expect(text(".ask p")).toBe("Continue?");
    expect(text(".ask-yes")).toBe("Yes");

    click(".ask-yes");
    expect(await answer).toBe(true);
  });

  it("sets the view from a component with useRenderDialog", async () => {
    await page();
    mountIn(RenderAskIn, { environment });
    await settle();
    const answer = dialogs.confirm("Continue?").promise();
    await settle();
    expect(text(".ask p")).toBe("Continue?");
    expect(text(".ask-yes")).toBe("Yes");

    click(".ask-yes");
    expect(await answer).toBe(true);
  });

  it("gives its dialog for as long as it is mounted", async () => {
    const service = await page();
    mountIn(DialogHostIn, { environment, view: DialogView });
    await settle();
    expect(service.state.value.context?.view).toBe(DialogView);

    unmount!();
    unmount = undefined;
    await settle();
    expect(service.state.value.context).toBeUndefined();
  });

  it("resolves the page service for useDialog", async () => {
    await page();
    mountIn(CaptureIn, { environment });
    await settle();
    const own = { alert: vi.fn(), confirm: vi.fn(() => true), prompt: vi.fn(() => "Ada") };
    vi.stubGlobal("window", own);

    expect(await capturedDialog()!.confirm("Delete?").promise()).toBe(true);
    expect(own.confirm).toHaveBeenCalledWith("Delete?");
  });

  it("falls back to the browser's own dialog without a page environment", async () => {
    mountIn(CaptureIn);
    await settle();
    const own = { alert: vi.fn(), confirm: vi.fn(() => true), prompt: vi.fn(() => "Ada") };
    vi.stubGlobal("window", own);

    expect(await capturedDialog()!.confirm("Delete?").promise()).toBe(true);
    expect(own.confirm).toHaveBeenCalledWith("Delete?");
  });
});
