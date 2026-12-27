import type { Environment } from "@efkit/ui-platform-react/hydration";
import type { Dialog } from "@efkit/ui-react/dialog";
import type { ReactNode } from "react";
import { createClientEnvironment, LevelEnvironment } from "@efkit/ui-platform-react/hydration";
import {
  DialogHost,
  DialogService,
  DialogStore,
  DialogView,
  NativeDialog,
  useDialog,
  useRenderDialog,
} from "@efkit/ui-react/dialog";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Ask } from "./fixtures/ask.tsx";

/** Lets React flush its renders and effects, and a call reach the host. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

let root: Root | undefined;
let environment: (Environment & { dispose(): Promise<void> }) | undefined;
let dialogs: Dialog;
afterEach(async () => {
  root?.unmount();
  root = undefined;
  await environment?.dispose();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

/** Puts the browser on a page with one dialog service. */
async function page() {
  environment = await createClientEnvironment(DialogService.layer());
  const service = environment.resolve(DialogStore)!;
  dialogs = environment.resolve(DialogService)!;
  return service;
}

/** Renders into the page, under its environment; `null` renders without one. */
function mount(children: ReactNode, env: Environment | null = environment ?? null): void {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  root.render(env === null ? children : createElement(LevelEnvironment, { value: env }, children));
}

const element = (selector: string) => document.querySelector(selector);
const text = (selector: string) => element(selector)?.textContent ?? null;
const click = (selector: string) =>
  element(selector)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

describe("DialogHost", () => {
  it("uses the browser's own dialog by default when no view is given", async () => {
    const service = await page();
    const own = { alert: vi.fn(), confirm: vi.fn(() => true), prompt: vi.fn(() => "Ada") };
    vi.stubGlobal("window", own);
    mount(createElement(DialogHost));
    await settle();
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
    mount(createElement(DialogHost, { view: DialogView }));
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
    mount(
      createElement(DialogHost, { view: Ask, options: { submitLabel: "Yes", cancelLabel: "No" } }),
    );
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
    function Custom() {
      useRenderDialog(Ask, { submitLabel: "Yes", cancelLabel: "No" });
      return createElement(DialogHost);
    }
    mount(createElement(Custom));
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
    mount(createElement(DialogHost, { view: DialogView }));
    await settle();
    expect(service.state.value.context?.view).toBe(DialogView);

    root!.unmount();
    root = undefined;
    await settle();
    expect(service.state.value.context).toBeUndefined();
  });

  it("resolves the page service for useDialog", async () => {
    await page();
    let captured: Dialog | undefined;
    function Capture() {
      captured = useDialog();
      return null;
    }
    mount(createElement(Capture));
    await settle();
    const own = { alert: vi.fn(), confirm: vi.fn(() => true), prompt: vi.fn(() => "Ada") };
    vi.stubGlobal("window", own);

    expect(await captured!.confirm("Delete?").promise()).toBe(true);
    expect(own.confirm).toHaveBeenCalledWith("Delete?");
  });

  it("falls back to the browser's own dialog without a page environment", async () => {
    let captured: Dialog | undefined;
    function Capture() {
      captured = useDialog();
      return null;
    }
    mount(createElement(Capture), null);
    await settle();
    const own = { alert: vi.fn(), confirm: vi.fn(() => true), prompt: vi.fn(() => "Ada") };
    vi.stubGlobal("window", own);

    expect(await captured!.confirm("Delete?").promise()).toBe(true);
    expect(own.confirm).toHaveBeenCalledWith("Delete?");
  });
});
