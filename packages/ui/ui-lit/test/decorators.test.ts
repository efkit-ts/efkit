import type { Dialog } from "@efkit/ui/dialog";
import type { Form } from "@efkit/ui/form";
import { LitUiEnvironment } from "@efkit/ui-platform-lit/hydration";
import { createStore } from "@efkit/ui/store";
import { Context } from "effect";
import { Schema } from "effect";
import { LitElement, html } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDialog } from "../src/dialog.js";
import { createForm } from "../src/form.js";
import { useForm } from "../src/form.js";
import { useService } from "../src/services.js";
import { useStore } from "../src/store.js";
import { useWsEvent } from "../src/ws.js";
import { TestHost } from "./host.js";

class Label extends Context.Service<Label, string>()("test/lit-decorator/Label") {}

const count = createStore(0);
const SignupSchema = Schema.Struct({ email: Schema.String, name: Schema.String });
const SignupForm = createForm(SignupSchema, { mode: "onChange" });

class DecoratedElement extends LitElement {
  @useStore(count)
  count!: number;

  @useService(Label)
  label?: string;

  @useForm(SignupForm, { initialValues: { email: "", name: "" } })
  form!: Form<typeof SignupSchema>;

  @useDialog()
  dialog!: Dialog;

  render() {
    return html`<span class="count">${this.count}</span>
      <span class="label">${this.label}</span>
      <span class="email">${this.form.field("/email").value()}</span>`;
  }
}
customElements.define("efkit-decorated-element", DecoratedElement);

afterEach(() => {
  LitUiEnvironment.setClient(undefined);
  document.body.innerHTML = "";
});

describe("Lit sugar decorators", () => {
  it("exposes store values, services, forms and dialogs through controllers", async () => {
    const environment = TestHost.fakeEnvironment((token) =>
      token === Label ? "product" : undefined,
    );
    LitUiEnvironment.setClient({ environment, routerHost: undefined as never });
    count.set(1);
    const element = document.createElement("efkit-decorated-element") as DecoratedElement;
    document.body.append(element);
    await element.updateComplete;
    expect(element.shadowRoot!.querySelector(".count")!.textContent).toBe("1");
    expect(element.shadowRoot!.querySelector(".label")!.textContent).toBe("product");
    expect(element.dialog.confirm).toBeTypeOf("function");
    count.set(2);
    await element.updateComplete;
    expect(element.shadowRoot!.querySelector(".count")!.textContent).toBe("2");
    element.form.setValue("/email", "ada@example.com");
    await element.updateComplete;
    expect(element.shadowRoot!.querySelector(".email")!.textContent).toBe("ada@example.com");
    element.remove();
  });
});

describe("Lit event decorators", () => {
  it("subscribes decorated methods while the element is connected", async () => {
    const storeToken = { name: "ws-store" };
    const token = { store: storeToken } as never;
    const off = vi.fn();
    let listener: ((event: { data?: { socketId?: string } }) => void) | undefined;
    const client = {
      connect: vi.fn(),
      close: vi.fn(() => Promise.resolve()),
      on: vi.fn((_pattern: string, next: typeof listener) => {
        listener = next;
        return off;
      }),
    };
    const environment = TestHost.fakeEnvironment((candidate) =>
      candidate === token ? client : undefined,
    );
    LitUiEnvironment.setClient({ environment, routerHost: undefined as never });
    class EventElement extends LitElement {
      socketId = "";

      @useWsEvent(token, "connected")
      onConnected(event: { data?: { socketId?: string } }) {
        this.socketId = event.data?.socketId ?? "";
      }
    }
    customElements.define("efkit-decorated-events", EventElement);
    const element = document.createElement("efkit-decorated-events") as EventElement;
    document.body.append(element);
    await element.updateComplete;
    expect(client.on).toHaveBeenCalledWith("connected", expect.any(Function));
    listener?.({ data: { socketId: "socket-1" } });
    expect(element.socketId).toBe("socket-1");
    element.remove();
    expect(off).toHaveBeenCalledOnce();
  });
});
