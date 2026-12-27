import { createClientEnvironment } from "@efkit/ui-platform-lit/hydration";
import { DialogService, DialogStore } from "@efkit/ui/dialog";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DialogHost, DialogView, NativeDialog } from "../src/dialog.js";

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

let dispose: (() => Promise<void>) | undefined;
afterEach(async () => {
  await dispose?.();
  dispose = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

async function mountHost(view?: typeof DialogView) {
  const environment = await createClientEnvironment(DialogService.layer());
  dispose = () => environment.dispose();
  const service = environment.resolve(DialogStore)!;
  const dialogs = environment.resolve(DialogService)!;
  const host = new DialogHost();
  (host as unknown as { __efkitLevel?: unknown }).__efkitLevel = {
    environment,
    routerHost: undefined,
    server: false,
  };
  if (view) {
    host.view = view;
  }
  document.body.append(host);
  await host.updateComplete;
  await settle();
  return { service, dialogs, host };
}

function deepQuery(root: Document | ShadowRoot, selector: string): Element | null {
  const direct = root.querySelector(selector);
  if (direct) {
    return direct;
  }
  for (const element of root.querySelectorAll("*")) {
    if (element.shadowRoot) {
      const found = deepQuery(element.shadowRoot, selector);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

describe("Lit DialogHost", () => {
  it("uses the browser dialog by default when no view is provided", async () => {
    const { service, dialogs } = await mountHost();
    expect(service.state.value.context?.view).toBe(NativeDialog);
    const own = { alert: vi.fn(), confirm: vi.fn(() => true), prompt: vi.fn(() => "Ada") };
    vi.stubGlobal("window", own);
    expect(await dialogs.confirm("Delete?").promise()).toBe(true);
    expect(own.confirm).toHaveBeenCalledWith("Delete?");
  });

  it("renders the explicit DialogView LitElement", async () => {
    const { service, dialogs } = await mountHost(DialogView);
    expect(service.state.value.context?.view).toBe(DialogView);
    const answer = dialogs.confirm("Delete this draft?").promise();
    await settle();
    expect(deepQuery(document, ".efkit-dialog p")?.textContent).toBe("Delete this draft?");
    (deepQuery(document, ".efkit-dialog-submit") as HTMLElement).click();
    expect(await answer).toBe(true);
  });
});
