import type {
  CharacterRule,
  PasswordPolicy,
  PasswordPolicyRule,
  PasswordPolicyRuleName,
  PasswordStrengthOptions,
} from "../types/password-strength.js";

const DEFAULT_CHARACTERS = {
  special: "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~",
  lower: "abcdefghijklmnopqrstuvwxyz",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  digit: "0123456789",
} as const;

type Category = keyof typeof DEFAULT_CHARACTERS;

const CATEGORY_LABELS: Record<Category, { readonly one: string; readonly many: string }> = {
  special: { one: "special character", many: "special characters" },
  lower: { one: "lowercase letter", many: "lowercase letters" },
  upper: { one: "uppercase letter", many: "uppercase letters" },
  digit: { one: "digit", many: "digits" },
};

interface CompiledRule {
  readonly name: PasswordPolicyRuleName;
  readonly message: string;
  readonly test: (password: string) => boolean;
}

interface CompiledCategory {
  readonly rule: CompiledRule;
  readonly allowed: ReadonlySet<string>;
  readonly min: number;
}

function assertInteger(name: string, value: unknown, minimum: number): asserts value is number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum) {
    throw new Error(`Invalid password option "${name}": expected an integer >= ${minimum}`);
  }
}

function readBoolean(name: string, value: unknown): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "boolean") {
    throw new Error(`Invalid password option "${name}": expected a boolean`);
  }
  return value;
}

function readString(name: string, value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new Error(`Invalid password option "${name}": expected a string`);
  }
  return value;
}

function strengthEnabled(strength: PasswordStrengthOptions["strength"]): boolean {
  if (strength === undefined) {
    return false;
  }
  if (typeof strength === "boolean") {
    return strength;
  }
  if (typeof strength !== "object" || strength === null || Array.isArray(strength)) {
    throw new Error('Invalid password option "strength": expected a boolean or { enabled }');
  }
  return readBoolean("strength.enabled", strength.enabled) === true;
}

function compileCategory(
  category: Category,
  rule: CharacterRule | undefined,
  maxLength: number | undefined,
): CompiledCategory | undefined {
  if (rule === undefined) {
    return undefined;
  }
  if (typeof rule !== "object" || rule === null || Array.isArray(rule)) {
    throw new Error(`Invalid password option "${category}": expected a character rule`);
  }
  const enabled = readBoolean(`${category}.enabled`, rule.enabled) === true;
  const min = rule.min === undefined ? (enabled ? 1 : 0) : rule.min;
  assertInteger(`${category}.min`, min, 0);
  const include = readString(`${category}.include`, rule.include) ?? DEFAULT_CHARACTERS[category];
  const exclude = readString(`${category}.exclude`, rule.exclude) ?? "";
  const allowed = new Set<string>();
  for (const character of include) {
    if (!exclude.includes(character)) {
      allowed.add(character);
    }
  }
  if (enabled && min > 0 && allowed.size === 0) {
    throw new Error(
      `Invalid password option "${category}": no characters remain after applying exclude`,
    );
  }
  if (enabled && maxLength !== undefined && min > maxLength) {
    throw new Error(
      `Invalid password option "${category}": min ${min} exceeds maxLength ${maxLength}`,
    );
  }
  if (!enabled || min === 0) {
    return undefined;
  }
  const label = CATEGORY_LABELS[category];
  const count = min === 1 ? "one" : String(min);
  const noun = min === 1 ? label.one : label.many;
  return {
    rule: {
      name: category,
      message: `Password must contain at least ${count} ${noun}.`,
      test: (password) => {
        let found = 0;
        for (const character of password) {
          if (allowed.has(character)) {
            found += 1;
            if (found >= min) {
              return true;
            }
          }
        }
        return false;
      },
    },
    allowed,
    min,
  };
}

/** Compiles and validates one reusable password policy. */
export function createPasswordPolicy(options?: PasswordStrengthOptions): PasswordPolicy {
  if (
    options !== undefined &&
    (typeof options !== "object" || options === null || Array.isArray(options))
  ) {
    throw new Error("Invalid password options: expected an object");
  }
  const config = options ?? {};
  if (config.minLength !== undefined) {
    assertInteger("minLength", config.minLength, 0);
  }
  if (config.maxLength !== undefined) {
    assertInteger("maxLength", config.maxLength, 0);
  }
  if (
    config.minLength !== undefined &&
    config.maxLength !== undefined &&
    config.minLength > config.maxLength
  ) {
    throw new Error("Invalid password options: minLength exceeds maxLength");
  }
  const strength = strengthEnabled(config.strength);
  const rules: CompiledRule[] = [];
  if (config.minLength !== undefined) {
    const min = config.minLength;
    rules.push({
      name: "minLength",
      message: `Password must contain at least ${min} ${min === 1 ? "character" : "characters"}.`,
      test: (password) => password.length >= min,
    });
  }
  if (config.maxLength !== undefined) {
    const max = config.maxLength;
    rules.push({
      name: "maxLength",
      message: `Password must contain at most ${max} ${max === 1 ? "character" : "characters"}.`,
      test: (password) => password.length <= max,
    });
  }
  const categories: CompiledCategory[] = [];
  for (const category of ["special", "lower", "upper", "digit"] as const) {
    const compiled = compileCategory(category, config[category], config.maxLength);
    if (compiled) {
      categories.push(compiled);
      rules.push(compiled.rule);
    }
  }
  if (config.maxLength !== undefined) {
    const disjoint = categories.every((left, index) =>
      categories.slice(index + 1).every((right) => {
        for (const character of left.allowed) {
          if (right.allowed.has(character)) {
            return false;
          }
        }
        return true;
      }),
    );
    const required = categories.reduce((total, category) => total + category.min, 0);
    if (disjoint && required > config.maxLength) {
      throw new Error(
        `Invalid password options: character minimums require ${required} characters, exceeding maxLength ${config.maxLength}`,
      );
    }
  }
  return {
    strengthEnabled: strength,
    validate: (password) => {
      const value = typeof password === "string" ? password : "";
      const results: PasswordPolicyRule[] = rules.map((rule) => ({
        name: rule.name,
        valid: rule.test(value),
        message: rule.message,
      }));
      return {
        valid: results.every((rule) => rule.valid),
        rules: results,
      };
    },
  };
}
