import { createPasswordStrength } from "@efkit/ui-react/password-strength";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  PasswordOverrideProbe,
  PasswordPolicyProbe,
  PasswordStrengthProbe,
} from "./fixtures/password-strength.tsx";

const settle = () => new Promise((resolve) => setTimeout(resolve, 120));

let root: Root | undefined;
afterEach(() => {
  root?.unmount();
  root = undefined;
  document.body.innerHTML = "";
});

function render(component: typeof PasswordStrengthProbe, initialPassword: string): HTMLElement {
  const target = document.body.appendChild(document.createElement("div"));
  const created = createRoot(target);
  root = created;
  flushSync(() => created.render(createElement(component, { initialPassword })));
  return target;
}

const text = (target: HTMLElement, selector: string) =>
  target.querySelector(selector)?.textContent ?? null;

function setInput(target: HTMLElement, next: string): void {
  const input = target.querySelector<HTMLInputElement>(".password")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, next);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("React password strength hook", () => {
  it("handles password state and validates policy without strength loading", async () => {
    const target = render(PasswordPolicyProbe, "short");
    await settle();
    const input = target.querySelector<HTMLInputElement>(".password")!;
    expect(input.type).toBe("password");
    expect(input.autocomplete).toBe("new-password");
    expect(input.getAttribute("spellcheck")).toBe("false");
    expect(input.getAttribute("autocapitalize")).toBe("none");
    expect(input.getAttribute("autocorrect")).toBe("off");
    expect(input.value).toBe("short");
    expect(text(target, ".password-value")).toBe("short");

    expect(text(target, ".policy-valid")).toBe("false");
    expect(text(target, ".policy-rules")).toBe("minLength:false,upper:false,digit:false");
    expect(text(target, ".strength-status")).toBe("disabled");
    expect(text(target, ".strength-enabled")).toBe("false");
    expect(text(target, ".strength-number")).toBe("");
    expect(text(target, ".feedback-warning")).toBe("");
    expect(text(target, ".suggestions")).toBe("");

    setInput(target, "Password1");
    await settle();
    expect(input.value).toBe("Password1");
    expect(text(target, ".password-value")).toBe("Password1");
    expect(text(target, ".policy-valid")).toBe("true");
    expect(text(target, ".policy-rules")).toBe("minLength:true,upper:true,digit:true");

    setInput(target, "password");
    await settle();
    expect(text(target, ".policy-valid")).toBe("false");

    target.querySelector<HTMLButtonElement>(".password-clear")!.click();
    await settle();
    expect(input.value).toBe("");
    expect(text(target, ".password-value")).toBe("");
    expect(text(target, ".policy-valid")).toBe("false");
  });

  it("lets consumer input overrides win", async () => {
    const target = render(PasswordOverrideProbe, "");
    await settle();
    const input = target.querySelector<HTMLInputElement>(".password")!;
    expect(input.type).toBe("password");
    expect(input.autocomplete).toBe("current-password");
    expect(input.name).toBe("password");
  });

  it("estimates strength lazily and reports score, label, feedback and suggestions", async () => {
    const target = render(PasswordStrengthProbe, "password");
    expect(text(target, ".strength-status")).toBe("loading");
    expect(text(target, ".strength-score")).toBe("");
    expect(text(target, ".strength-number")).toBe("");
    await settle();
    expect(text(target, ".password-value")).toBe("password");
    expect(text(target, ".policy-valid")).toBe("false");
    expect(text(target, ".strength-status")).toBe("ready");
    expect(text(target, ".strength-score")).toBe("0");
    expect(text(target, ".strength-label")).toBe("Very weak");
    expect(text(target, ".strength-number")).toBe("0");
    expect(text(target, ".strength-max")).toBe("4");
    expect(text(target, ".feedback-warning")).toBe("This is a heavily used password.");
    expect(text(target, ".feedback-suggestions")).toBe("Add more words that are less common.");
    expect(text(target, ".suggestions")).toBe("Add more words that are less common.");

    setInput(target, "v3ry-L0ng!Random#Passphrase-9876");
    await settle();
    expect(text(target, ".policy-valid")).toBe("true");
    expect(text(target, ".policy-rules")).toBe(
      "minLength:true,special:true,lower:true,upper:true,digit:true",
    );
    expect(text(target, ".password-value")).toBe("v3ry-L0ng!Random#Passphrase-9876");
    expect(text(target, ".strength-status")).toBe("ready");
    expect(text(target, ".strength-score")).toBe("4");
    expect(text(target, ".strength-label")).toBe("Very strong");
    expect(text(target, ".strength-number")).toBe("4");
    expect(text(target, ".feedback-warning")).toBe("");
    expect(text(target, ".suggestions")).toBe("");
  });

  it("throws when the factory receives an invalid configuration", () => {
    expect(() => createPasswordStrength({ minLength: 8, maxLength: 4 })).toThrow(/minLength/);
    expect(() =>
      createPasswordStrength({ upper: { enabled: true, include: "A", exclude: "A" } }),
    ).toThrow(/upper/);
  });
});
