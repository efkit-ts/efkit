import type { PasswordStrengthEstimator, PasswordStrengthState } from "@efkit/ui/password-strength";
import {
  createPasswordController,
  createPasswordPolicy,
  createPasswordStrengthEvaluator,
  loadPasswordStrengthEstimator,
} from "@efkit/ui/password-strength";
import { describe, expect, it, vi } from "vitest";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function createSource(password: string, strength: PasswordStrengthState) {
  let current = password;
  return {
    password: () => current,
    setPassword: (next: string) => {
      current = next;
    },
    strength: () => strength,
  };
}

function fakeEstimator(
  estimate: (password: string) => {
    score: 0 | 1 | 2 | 3 | 4;
    warning?: string | undefined;
    suggestions: string[];
  },
): PasswordStrengthEstimator {
  return { estimate: (password) => estimate(password) };
}

describe("password policy", () => {
  it("validates configured length and character rules with readable messages", () => {
    const policy = createPasswordPolicy({
      minLength: 12,
      special: { enabled: true, include: "!@#$%^&*()", min: 1 },
      lower: { enabled: true },
      upper: { enabled: true, exclude: "OI" },
      digit: { enabled: true },
    });
    const result = policy.validate("abcdefghijkA1!");
    expect(result.valid).toBe(true);
    expect(result.rules.map((rule) => [rule.name, rule.valid])).toEqual([
      ["minLength", true],
      ["special", true],
      ["lower", true],
      ["upper", true],
      ["digit", true],
    ]);

    const invalid = policy.validate("OIoi");
    expect(invalid.valid).toBe(false);
    expect(invalid.rules).toEqual([
      {
        name: "minLength",
        valid: false,
        message: "Password must contain at least 12 characters.",
      },
      {
        name: "special",
        valid: false,
        message: "Password must contain at least one special character.",
      },
      {
        name: "lower",
        valid: true,
        message: "Password must contain at least one lowercase letter.",
      },
      {
        name: "upper",
        valid: false,
        message: "Password must contain at least one uppercase letter.",
      },
      {
        name: "digit",
        valid: false,
        message: "Password must contain at least one digit.",
      },
    ]);
  });

  it("treats omitted and disabled rules as inactive and defaults enabled min to 1", () => {
    const policy = createPasswordPolicy({
      minLength: 4,
      upper: { min: 5 },
      lower: { enabled: false, min: 5 },
      digit: { enabled: true },
    });
    expect(policy.validate("1234").rules.map((rule) => rule.name)).toEqual(["minLength", "digit"]);
    expect(policy.validate("1234").valid).toBe(true);
    expect(policy.validate("abc").rules.find((rule) => rule.name === "digit")?.message).toBe(
      "Password must contain at least one digit.",
    );
  });

  it("supports maxLength, custom includes, excludes and multiple counts", () => {
    const policy = createPasswordPolicy({
      maxLength: 5,
      special: { enabled: true, include: "!@", min: 2 },
      upper: { enabled: true, min: 2, exclude: "AB" },
    });
    expect(policy.validate("!@CDE").valid).toBe(true);
    const result = policy.validate("!ABCDEF");
    expect(result.rules).toEqual([
      {
        name: "maxLength",
        valid: false,
        message: "Password must contain at most 5 characters.",
      },
      {
        name: "special",
        valid: false,
        message: "Password must contain at least 2 special characters.",
      },
      {
        name: "upper",
        valid: true,
        message: "Password must contain at least 2 uppercase letters.",
      },
    ]);
  });

  it("throws during factory creation for contradictory or invalid options", () => {
    expect(() => createPasswordPolicy({ minLength: 8, maxLength: 4 })).toThrow(/minLength/);
    expect(() => createPasswordPolicy({ minLength: -1 })).toThrow(/minLength/);
    expect(() => createPasswordPolicy({ maxLength: 1.5 })).toThrow(/maxLength/);
    expect(() => createPasswordPolicy({ upper: { enabled: true, min: -1 } })).toThrow(/upper/);
    expect(() => createPasswordPolicy({ upper: { enabled: "yes" as unknown as boolean } })).toThrow(
      /upper/,
    );
    expect(() =>
      createPasswordPolicy({ upper: { enabled: true, include: "A", exclude: "A" } }),
    ).toThrow(/upper/);
    expect(() => createPasswordPolicy({ maxLength: 2, upper: { enabled: true, min: 3 } })).toThrow(
      /upper/,
    );
    expect(() =>
      createPasswordPolicy({
        maxLength: 4,
        lower: { enabled: true, min: 3 },
        upper: { enabled: true, min: 3 },
      }),
    ).toThrow(/maxLength/);
    expect(() => createPasswordPolicy({ strength: "yes" as unknown as boolean })).toThrow(
      /strength/,
    );
  });
});

describe("password controller", () => {
  it("binds the current value and change handlers to native input props", () => {
    const policy = createPasswordPolicy({ minLength: 4 });
    const source = createSource("abcd", { enabled: false, status: "disabled" });
    const control = createPasswordController(policy, source);
    const props = control.input().getProps();
    expect(props).toMatchObject({
      type: "password",
      value: "abcd",
      autoComplete: "new-password",
      spellCheck: false,
      autoCapitalize: "none",
      autoCorrect: "off",
    });
    expect(typeof props.onChange).toBe("function");
    expect(typeof props.onInput).toBe("function");
    expect(control.password()).toBe("abcd");

    props.onChange({ currentTarget: { value: "typed" } as unknown as EventTarget });
    expect(source.password()).toBe("typed");
    expect(control.password()).toBe("typed");
    expect(control.input().getProps().value).toBe("typed");

    props.onInput({ currentTarget: { value: "input" } as unknown as EventTarget });
    expect(control.password()).toBe("input");

    control.setPassword("programmatic");
    expect(control.password()).toBe("programmatic");
    expect(control.input().getProps().value).toBe("programmatic");
    expect(control.policy().valid).toBe(true);
  });

  it("lets consumer overrides win over the generated input props", () => {
    const policy = createPasswordPolicy({ minLength: 4 });
    const source = createSource("abcd", { enabled: false, status: "disabled" });
    const control = createPasswordController(policy, source);
    const customChange = () => undefined;
    const props = control.input().getProps({
      autoComplete: "current-password",
      name: "password",
      value: "override",
      onChange: customChange,
    });
    expect(props.autoComplete).toBe("current-password");
    expect(props.name).toBe("password");
    expect(props.value).toBe("override");
    expect(props.onChange).toBe(customChange);
    expect(props.onInput).toBe(control.input().getProps().onInput);
  });

  it("returns disabled, loading, error and ready strength results", () => {
    const policy = createPasswordPolicy();
    const disabled = createPasswordController(
      policy,
      createSource("secret", { enabled: false, status: "disabled" }),
    );
    expect(disabled.strength()).toMatchObject({
      enabled: false,
      status: "disabled",
      max: 4,
    });
    expect(disabled.strength().asNumber()).toBeUndefined();
    expect(disabled.strength().label).toBeUndefined();
    expect(disabled.feedback()).toEqual({ warning: undefined, suggestions: [] });
    expect(disabled.suggestions()).toEqual([]);

    const loading = createPasswordController(
      policy,
      createSource("secret", { enabled: true, status: "loading" }),
    );
    expect(loading.strength()).toMatchObject({ enabled: true, status: "loading", max: 4 });
    expect(loading.strength().asNumber()).toBeUndefined();
    expect(loading.strength().score).toBeUndefined();

    const error = createPasswordController(
      policy,
      createSource("secret", { enabled: true, status: "error" }),
    );
    expect(error.strength()).toMatchObject({ enabled: true, status: "error", max: 4 });
    expect(error.strength().asNumber()).toBeUndefined();

    const ready = createPasswordController(
      policy,
      createSource("secret", {
        enabled: true,
        status: "ready",
        score: 3,
        warning: "Common pattern",
        suggestions: ["Make it longer"],
      }),
    );
    expect(ready.strength()).toMatchObject({
      enabled: true,
      status: "ready",
      score: 3,
      max: 4,
      label: "Strong",
    });
    expect(ready.strength().asNumber()).toBe(3);
    expect(ready.feedback()).toEqual({
      warning: "Common pattern",
      suggestions: ["Make it longer"],
    });
    expect(ready.suggestions()).toEqual(["Make it longer"]);
  });
});

describe("password strength evaluator", () => {
  it("does not call the estimator when strength is disabled", () => {
    const loadEstimator = vi.fn(async () => fakeEstimator(() => ({ score: 0, suggestions: [] })));
    const onChange = vi.fn();
    const evaluator = createPasswordStrengthEvaluator({
      enabled: false,
      onChange,
      loadEstimator,
    });
    evaluator.evaluate("secret");
    expect(loadEstimator).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(evaluator.state()).toEqual({ enabled: false, status: "disabled" });
    expect(evaluator.stateFor("secret").status).toBe("disabled");
  });

  it("loads lazily, caches the estimator and avoids recalculating unchanged passwords", async () => {
    const estimate = vi.fn((password: string) => ({
      score: password === "long-password" ? (4 as const) : (1 as const),
      warning: password === "short" ? "Too short" : undefined,
      suggestions: password === "short" ? ["Use more characters"] : [],
    }));
    const loadEstimator = vi.fn(async () => fakeEstimator(estimate));
    const states: PasswordStrengthState[] = [];
    const evaluator = createPasswordStrengthEvaluator({
      enabled: true,
      onChange: (state) => states.push(state),
      loadEstimator,
    });
    expect(evaluator.stateFor("short").status).toBe("loading");
    evaluator.evaluate("short");
    expect(evaluator.stateFor("short").status).toBe("loading");
    await settle();
    expect(evaluator.stateFor("short")).toMatchObject({
      status: "ready",
      score: 1,
      warning: "Too short",
      suggestions: ["Use more characters"],
    });
    expect(estimate).toHaveBeenCalledTimes(1);
    expect(states.map((state) => state.status)).toEqual(["ready"]);

    evaluator.evaluate("short");
    expect(estimate).toHaveBeenCalledTimes(1);

    evaluator.evaluate("long-password");
    expect(evaluator.stateFor("long-password")).toMatchObject({ status: "ready", score: 4 });
    expect(estimate).toHaveBeenCalledTimes(2);
  });

  it("ignores stale async evaluations after the password changes", async () => {
    let resolve!: (estimator: PasswordStrengthEstimator) => void;
    const loadEstimator = vi.fn(
      () =>
        new Promise<PasswordStrengthEstimator>((done) => {
          resolve = done;
        }),
    );
    const estimate = vi.fn((password: string) => ({
      score: password === "newer" ? (4 as const) : (0 as const),
      suggestions: [],
    }));
    const evaluator = createPasswordStrengthEvaluator({
      enabled: true,
      onChange: () => undefined,
      loadEstimator,
    });
    evaluator.evaluate("older");
    evaluator.evaluate("newer");
    expect(loadEstimator).toHaveBeenCalledTimes(2);
    resolve(fakeEstimator(estimate));
    await settle();
    expect(evaluator.stateFor("newer")).toMatchObject({ status: "ready", score: 4 });
    expect(evaluator.stateFor("older").status).toBe("loading");
    expect(estimate).toHaveBeenCalledTimes(1);
    expect(estimate).toHaveBeenCalledWith("newer");
  });

  it("reports initialization and estimator errors and retries a failed load", async () => {
    const loadEstimator = vi
      .fn<() => Promise<PasswordStrengthEstimator>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(
        fakeEstimator(() => {
          throw new Error("boom");
        }),
      )
      .mockResolvedValueOnce(fakeEstimator(() => ({ score: 2, suggestions: [] })));
    const evaluator = createPasswordStrengthEvaluator({
      enabled: true,
      onChange: () => undefined,
      loadEstimator,
    });
    evaluator.evaluate("first");
    await settle();
    expect(evaluator.state()).toEqual({ enabled: true, status: "error" });
    expect(evaluator.stateFor("first").status).toBe("error");

    evaluator.evaluate("second");
    await settle();
    expect(evaluator.state()).toEqual({ enabled: true, status: "error" });

    evaluator.evaluate("third");
    await settle();
    expect(evaluator.state()).toMatchObject({ status: "ready", score: 2 });
  });

  it("drops pending results after disposal", async () => {
    let resolve!: (estimator: PasswordStrengthEstimator) => void;
    const onChange = vi.fn();
    const evaluator = createPasswordStrengthEvaluator({
      enabled: true,
      onChange,
      loadEstimator: () =>
        new Promise<PasswordStrengthEstimator>((done) => {
          resolve = done;
        }),
    });
    evaluator.evaluate("secret");
    evaluator.dispose();
    resolve(fakeEstimator(() => ({ score: 4, suggestions: [] })));
    await settle();
    expect(onChange).not.toHaveBeenCalled();
    expect(evaluator.state().status).toBe("loading");
  });
});

describe("zxcvbn estimator", () => {
  it("shares one dynamic import and returns score, feedback and suggestions without the password", async () => {
    const first = loadPasswordStrengthEstimator();
    const second = loadPasswordStrengthEstimator();
    expect(first).toBe(second);
    const estimator = await first;
    const weak = estimator.estimate("password");
    expect(weak.score).toBeGreaterThanOrEqual(0);
    expect(weak.score).toBeLessThanOrEqual(4);
    expect(Array.isArray(weak.suggestions)).toBe(true);
    expect("password" in weak).toBe(false);
    expect("sequence" in weak).toBe(false);
    const strong = estimator.estimate("v3ry-L0ng!Random#Passphrase-9876");
    expect(strong.score).toBeGreaterThan(weak.score);
  });
});
