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
import { effect, track } from "ripple";

/** A reactive password value: a tracked string, a getter, or a plain string. */
export type PasswordStrengthValue = string | (() => string) | { readonly value: string };

/** Creates a Ripple hook for one password policy and optional strength estimator. */
export function createPasswordStrength(
  options?: PasswordStrengthOptions,
): (value: PasswordStrengthValue) => PasswordStrengthControl {
  const policy = createPasswordPolicy(options);
  const enabled = policy.strengthEnabled;
  return function usePasswordStrength(value: PasswordStrengthValue): PasswordStrengthControl {
    const strength = track<PasswordStrengthState>(
      enabled ? { enabled: true, status: "loading" } : { enabled: false, status: "disabled" },
    );
    const evaluator = createPasswordStrengthEvaluator({
      enabled,
      onChange: (next) => {
        strength.value = next;
      },
    });
    const readValue = (): string => {
      if (typeof value === "string") {
        return value;
      }
      if (typeof value === "function") {
        return value();
      }
      return value.value;
    };
    effect(() => () => evaluator.dispose());
    effect(() => {
      evaluator.evaluate(readValue());
    });
    return createPasswordController(policy, {
      value: readValue,
      strength: () => {
        void strength.value;
        return evaluator.stateFor(readValue());
      },
    });
  };
}
