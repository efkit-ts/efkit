/** A character category rule; omitted or `enabled: false` disables it. */
export interface CharacterRule {
  /** Enables the category; omitted or `false` disables it. */
  readonly enabled?: boolean | undefined;
  /** Minimum occurrences when enabled; defaults to `1`. */
  readonly min?: number | undefined;
  /** Characters that count for the category; defaults to the category's standard set. */
  readonly include?: string | undefined;
  /** Characters excluded from the category. */
  readonly exclude?: string | undefined;
}

/** Enables optional password strength estimation. */
export interface PasswordStrengthFeatureOptions {
  readonly enabled?: boolean | undefined;
}

/** What `createPasswordStrength` takes. */
export interface PasswordStrengthOptions {
  readonly minLength?: number | undefined;
  readonly maxLength?: number | undefined;
  readonly special?: CharacterRule | undefined;
  readonly lower?: CharacterRule | undefined;
  readonly upper?: CharacterRule | undefined;
  readonly digit?: CharacterRule | undefined;
  /** Enables zxcvbn estimation; `true` or `{ enabled: true }` enables it. */
  readonly strength?: PasswordStrengthFeatureOptions | boolean | undefined;
}

export type PasswordPolicyRuleName =
  | "minLength"
  | "maxLength"
  | "special"
  | "lower"
  | "upper"
  | "digit";

/** One configured password policy requirement and its current result. */
export interface PasswordPolicyRule {
  readonly name: PasswordPolicyRuleName;
  readonly valid: boolean;
  readonly message: string;
}

/** The synchronous result of evaluating a password against a compiled policy. */
export interface PasswordPolicyResult {
  readonly valid: boolean;
  readonly rules: readonly PasswordPolicyRule[];
}

/** A compiled, reusable password policy. */
export interface PasswordPolicy {
  readonly strengthEnabled: boolean;
  validate(this: void, password: string): PasswordPolicyResult;
}

export type PasswordStrengthStatus = "disabled" | "loading" | "ready" | "error";
export type PasswordStrengthScore = 0 | 1 | 2 | 3 | 4;

/** The public strength result for the current password. */
export interface PasswordStrengthResult {
  readonly enabled: boolean;
  readonly status: PasswordStrengthStatus;
  readonly score?: PasswordStrengthScore | undefined;
  readonly max: 4;
  readonly label?: string | undefined;
  asNumber(this: void): number | undefined;
}

/** Estimator-generated feedback for the current password. */
export interface PasswordFeedback {
  readonly warning: string | undefined;
  readonly suggestions: string[];
}

/** Internal strength state shared by evaluators, hooks and controllers. */
export interface PasswordStrengthState {
  readonly enabled: boolean;
  readonly status: PasswordStrengthStatus;
  readonly score?: PasswordStrengthScore | undefined;
  readonly warning?: string | undefined;
  readonly suggestions?: readonly string[] | undefined;
}

/** The structural event the generated password input props read. */
export interface PasswordInputEvent {
  readonly currentTarget: EventTarget | null;
  readonly target?: EventTarget | null;
}

/** Props for a native password input, bound to the current password state. */
export interface PasswordInputProps {
  readonly type: "password";
  readonly value: string;
  readonly autoComplete: string;
  readonly spellCheck: boolean;
  readonly autoCapitalize: "none";
  readonly autoCorrect: "off";
  onChange(this: void, event: PasswordInputEvent): void;
  onInput(this: void, event: PasswordInputEvent): void;
}

/** The password input binding: native props for a password input. */
export interface PasswordInputBinding {
  getProps<T extends object = {}>(this: void, overrides?: T): PasswordInputProps & T;
}

/** The controller returned by the password strength hook. */
export interface PasswordStrengthControl {
  password(this: void): string;
  setPassword(this: void, password: string): void;
  input(this: void): PasswordInputBinding;
  policy(this: void): PasswordPolicyResult;
  strength(this: void): PasswordStrengthResult;
  feedback(this: void): PasswordFeedback;
  suggestions(this: void): string[];
}

/** A strength estimate without any password or match details. */
export interface PasswordEstimate {
  readonly score: PasswordStrengthScore;
  readonly warning?: string | undefined;
  readonly suggestions: readonly string[];
}

/** The replaceable strength estimator contract. */
export interface PasswordStrengthEstimator {
  estimate(this: void, password: string): PasswordEstimate;
}

/** What a controller reads and writes: the current password and strength state. */
export interface PasswordControllerSource {
  password(this: void): string;
  setPassword(this: void, password: string): void;
  strength(this: void): PasswordStrengthState;
}

/** What a strength evaluator takes. */
export interface PasswordStrengthEvaluatorOptions {
  readonly enabled: boolean;
  readonly onChange: (state: PasswordStrengthState) => void;
  readonly loadEstimator?: (() => Promise<PasswordStrengthEstimator>) | undefined;
}

/** Evaluates passwords lazily and guards against stale async results. */
export interface PasswordStrengthEvaluator {
  state(this: void): PasswordStrengthState;
  stateFor(this: void, password: string): PasswordStrengthState;
  evaluate(this: void, password: string): void;
  dispose(this: void): void;
}
