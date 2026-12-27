import { ContextProvider } from "@lit/context";
import type { ElementLevel } from "../types/hooks.js";
import { levelContext } from "./level-context.js";

const levelTag = "efkit-level";

/**
 * Defines the provider element the view renderer wraps around each rendered level. It is a plain
 * element with no shadow root or layout box: its light children are the level's component.
 */
export function defineLevelElement(): void {
  if (typeof HTMLElement !== "function") {
    return;
  }
  const registry = globalThis.customElements;
  if (!registry || registry.get(levelTag) !== undefined) {
    return;
  }
  class EfkitLevelElement extends HTMLElement {
    #provider: ContextProvider<typeof levelContext, HTMLElement>;

    constructor() {
      super();
      this.#provider = new ContextProvider(this, { context: levelContext });
    }

    get level(): ElementLevel | undefined {
      return this.#provider.value;
    }

    set level(value: ElementLevel | undefined) {
      this.#provider.setValue(value);
    }

    connectedCallback(): void {
      this.#provider.hostConnected();
    }
  }
  registry.define(levelTag, EfkitLevelElement);
}
