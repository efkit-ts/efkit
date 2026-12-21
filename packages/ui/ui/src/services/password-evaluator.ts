import type {
  PasswordEstimate,
  PasswordStrengthEstimator,
  PasswordStrengthEvaluator,
  PasswordStrengthEvaluatorOptions,
  PasswordStrengthState,
} from "../types/password-strength.js";
import { loadPasswordStrengthEstimator } from "./password-estimator.js";

const DISABLED_STATE: PasswordStrengthState = { enabled: false, status: "disabled" };
const LOADING_STATE: PasswordStrengthState = { enabled: true, status: "loading" };
const ERROR_STATE: PasswordStrengthState = { enabled: true, status: "error" };

function stateEqual(left: PasswordStrengthState, right: PasswordStrengthState): boolean {
  if (
    left.enabled !== right.enabled ||
    left.status !== right.status ||
    left.score !== right.score ||
    left.warning !== right.warning
  ) {
    return false;
  }
  const leftSuggestions = left.suggestions ?? [];
  const rightSuggestions = right.suggestions ?? [];
  if (leftSuggestions.length !== rightSuggestions.length) {
    return false;
  }
  return leftSuggestions.every((suggestion, index) => suggestion === rightSuggestions[index]);
}

function readyState(estimate: PasswordEstimate): PasswordStrengthState {
  return {
    enabled: true,
    status: "ready",
    score: estimate.score,
    warning: estimate.warning,
    suggestions: estimate.suggestions,
  };
}

/** Runs lazy strength evaluation for one password sequence, ignoring stale results. */
export function createPasswordStrengthEvaluator(
  options: PasswordStrengthEvaluatorOptions,
): PasswordStrengthEvaluator {
  const { enabled, onChange } = options;
  const loadEstimator = options.loadEstimator ?? loadPasswordStrengthEstimator;
  let state: PasswordStrengthState = enabled ? LOADING_STATE : DISABLED_STATE;
  let estimator: PasswordStrengthEstimator | undefined;
  let lastPassword: string | undefined;
  let generation = 0;
  let disposed = false;

  const emit = (next: PasswordStrengthState): void => {
    if (disposed || stateEqual(state, next)) {
      return;
    }
    state = next;
    onChange(state);
  };

  const estimateWith = (
    current: PasswordStrengthEstimator,
    password: string,
  ): PasswordStrengthState => {
    try {
      return readyState(current.estimate(password));
    } catch {
      return ERROR_STATE;
    }
  };

  return {
    state: () => state,
    stateFor: (password) => {
      if (!enabled) {
        return DISABLED_STATE;
      }
      const value = typeof password === "string" ? password : "";
      return value === lastPassword ? state : LOADING_STATE;
    },
    evaluate: (password) => {
      if (!enabled || disposed) {
        return;
      }
      const value = typeof password === "string" ? password : "";
      if (value === lastPassword) {
        return;
      }
      lastPassword = value;
      const current = ++generation;
      if (estimator) {
        const next = estimateWith(estimator, value);
        if (next.status !== "ready") {
          estimator = undefined;
        }
        emit(next);
        return;
      }
      if (state.status !== "loading") {
        emit(LOADING_STATE);
      }
      void loadEstimator().then(
        (loaded) => {
          if (disposed || current !== generation) {
            return;
          }
          const next = estimateWith(loaded, value);
          estimator = next.status === "ready" ? loaded : undefined;
          emit(next);
        },
        () => {
          if (disposed || current !== generation) {
            return;
          }
          emit(ERROR_STATE);
        },
      );
    },
    dispose: () => {
      disposed = true;
      generation += 1;
      lastPassword = undefined;
    },
  };
}
