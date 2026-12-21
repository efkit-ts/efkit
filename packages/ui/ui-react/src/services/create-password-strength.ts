import type {
  PasswordStrengthControl,
  PasswordStrengthEvaluator,
  PasswordStrengthOptions,
} from "@efkit/ui/password-strength";
import {
  createPasswordController,
  createPasswordPolicy,
  createPasswordStrengthEvaluator,
} from "@efkit/ui/password-strength";
import { useEffect, useRef, useState } from "react";

/** Creates a React hook for one password policy and optional strength estimator. */
export function createPasswordStrength(
  options?: PasswordStrengthOptions,
): (defaultValue?: string) => PasswordStrengthControl {
  const policy = createPasswordPolicy(options);
  const enabled = policy.strengthEnabled;
  return function usePasswordStrength(defaultValue?: string): PasswordStrengthControl {
    const [value, setValue] = useState(() => defaultValue ?? "");
    const evaluatorRef = useRef<PasswordStrengthEvaluator | undefined>(undefined);
    const mountedRef = useRef(true);
    const [, setVersion] = useState(0);
    if (!evaluatorRef.current) {
      evaluatorRef.current = createPasswordStrengthEvaluator({
        enabled,
        onChange: () => {
          if (mountedRef.current) {
            setVersion((version) => version + 1);
          }
        },
      });
    }
    const evaluator = evaluatorRef.current;
    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);
    useEffect(() => {
      evaluator.evaluate(value);
    }, [evaluator, value]);
    return createPasswordController(policy, {
      password: () => value,
      setPassword: setValue,
      strength: () => evaluator.stateFor(value),
    });
  };
}
