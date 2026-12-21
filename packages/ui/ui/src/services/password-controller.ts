import type {
  PasswordControllerSource,
  PasswordFeedback,
  PasswordInputBinding,
  PasswordInputProps,
  PasswordPolicy,
  PasswordStrengthControl,
  PasswordStrengthResult,
  PasswordStrengthScore,
  PasswordStrengthState,
} from "../types/password-strength.js";

const STRENGTH_LABELS: Readonly<Record<PasswordStrengthScore, string>> = {
  0: "Very weak",
  1: "Weak",
  2: "Fair",
  3: "Strong",
  4: "Very strong",
};

const BASE_INPUT_PROPS: PasswordInputProps = {
  type: "password",
  autoComplete: "new-password",
  spellCheck: false,
  autoCapitalize: "none",
  autoCorrect: "off",
};

function strengthResult(state: PasswordStrengthState): PasswordStrengthResult {
  if (state.status === "ready" && state.score !== undefined) {
    const score = state.score;
    return {
      enabled: true,
      status: "ready",
      score,
      max: 4,
      label: STRENGTH_LABELS[score],
      asNumber: () => score,
    };
  }
  return {
    enabled: state.enabled,
    status: state.status,
    max: 4,
    asNumber: () => undefined,
  };
}

function feedbackResult(state: PasswordStrengthState): PasswordFeedback {
  if (state.status !== "ready") {
    return { warning: undefined, suggestions: [] };
  }
  return {
    warning: state.warning,
    suggestions: state.suggestions ? [...state.suggestions] : [],
  };
}

/** Builds the hook controller over a compiled policy and the current value/strength state. */
export function createPasswordController(
  policy: PasswordPolicy,
  source: PasswordControllerSource,
): PasswordStrengthControl {
  const input: PasswordInputBinding = {
    getProps: <T extends object = {}>(overrides?: T): PasswordInputProps & T =>
      ({ ...BASE_INPUT_PROPS, ...overrides }) as PasswordInputProps & T,
  };
  return {
    input: () => input,
    policy: () => policy.validate(source.value()),
    strength: () => strengthResult(source.strength()),
    feedback: () => feedbackResult(source.strength()),
    suggestions: () => feedbackResult(source.strength()).suggestions,
  };
}
