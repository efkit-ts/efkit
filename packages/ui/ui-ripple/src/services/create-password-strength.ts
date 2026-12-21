import type {
  PasswordStrengthControl,
  PasswordStrengthOptions,
  PasswordStrengthState,
} from "@efkit/ui/password-strength";
import {
  createPasswordController,
  createPasswordPolicy,
  createPasswordStrengthEvaluator,
} from "@efkit/ui/password-strength";
import { createRefKey, effect, track } from "ripple";

/** Creates a Ripple hook for one password policy and optional strength estimator. */
export function createPasswordStrength(
  options?: PasswordStrengthOptions,
): (defaultValue?: string) => PasswordStrengthControl {
  const policy = createPasswordPolicy(options);
  const enabled = policy.strengthEnabled;
  return function usePasswordStrength(defaultValue?: string): PasswordStrengthControl {
    const value = track(defaultValue ?? "");
    const strength = track<PasswordStrengthState>(
      enabled ? { enabled: true, status: "loading" } : { enabled: false, status: "disabled" },
    );
    const evaluator = createPasswordStrengthEvaluator({
      enabled,
      onChange: (next) => {
        strength.value = next;
      },
    });
    const readValue = (): string => value.value;
    const writeValue = (next: string): void => {
      value.value = next;
    };
    effect(() => () => evaluator.dispose());
    effect(() => {
      evaluator.evaluate(value.value);
    });
    const control = createPasswordController(policy, {
      password: readValue,
      setPassword: writeValue,
      strength: () => {
        void strength.value;
        return evaluator.stateFor(value.value);
      },
    });
    const refKey = createRefKey();
    const inputRef = (element: Element | null) => {
      if (!element || !("value" in element)) {
        return;
      }
      const input = element as HTMLInputElement;
      const next = readValue();
      if (input.value !== next) {
        input.value = next;
      }
    };
    return {
      ...control,
      input: () => ({
        ...control.input(),
        getProps: <T extends object = {}>(overrides?: T) => ({
          ...control.input().getProps(overrides),
          [refKey]: inputRef,
        }),
      }),
    };
  };
}
