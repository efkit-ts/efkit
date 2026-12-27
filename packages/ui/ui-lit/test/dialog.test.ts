import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { createClientEnvironment } from "@efkit/ui-platform-lit/hydration";
import { DialogService, DialogStore } from "@efkit/ui/dialog";
import { render } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DialogHost } from "../src/dialog/dialog-host.js";
import { DialogView } from "../src/dialog/dialog-view.js";
import { NativeDialog } from "../src/dialog/native-dialog.js";

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

let dispose: (() => Promise<void>) | undefined;
afterEach(async () => {
  await dispose?.();
  dispose = undefined;
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

async function mountHost(props: Parameters<typeof DialogHost>[0] = {}) {
  const environment = await createClientEnvironment(DialogService.layer());
  dispose = () => environment.dispose();
  const service = environment.resolve(DialogStore)!;
  const dialogs = environment.resolve(DialogService)!;
  const target = document.body.appendChild(document.createElement("div"));
  const host = hookRuntime.createHost("dialog-host", () => schedule(), false);
  host.environment = environment;
  let scheduled = false;
  function renderNow() {
    const output = hookRuntime.run(host, () => DialogHost(props));
    render(output as never, target);
    hookRuntime.commit(host);
  }
  function schedule() {
    if (scheduled) {
      return;
    }
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      renderNow();
    });
  }
  renderNow();
  await settle();
  return { service, dialogs, target };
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
    const { service, dialogs, target } = await mountHost({ view: DialogView });
    expect(service.state.value.context?.view).toBe(DialogView);
    const answer = dialogs.confirm("Delete this draft?").promise();
    await settle();
    expect(deepQuery(target.ownerDocument, ".efkit-dialog p")?.textContent).toBe(
      "Delete this draft?",
    );
    (deepQuery(target.ownerDocument, ".efkit-dialog-submit") as HTMLElement).click();
    expect(await answer).toBe(true);
  });
});
