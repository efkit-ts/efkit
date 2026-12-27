import { afterAll } from "vitest";

const global = globalThis as unknown as Record<string, unknown>;
for (const name of [
  "NodeFilter",
  "Node",
  "Element",
  "HTMLElement",
  "Comment",
  "Text",
  "DocumentFragment",
  "ShadowRoot",
]) {
  const value = (window as unknown as Record<string, unknown>)[name];
  if (global[name] === undefined && value !== undefined) {
    global[name] = value;
  }
}

afterAll(() => {
  window.scrollTo = () => undefined;
});
