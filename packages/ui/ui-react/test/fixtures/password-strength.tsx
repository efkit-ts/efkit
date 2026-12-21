import { createPasswordStrength } from "@efkit/ui-react/password-strength";

const useEnabled = createPasswordStrength({
  minLength: 12,
  special: { enabled: true, include: "!@#$%^&*()", min: 1 },
  lower: { enabled: true },
  upper: { enabled: true, exclude: "OI" },
  digit: { enabled: true },
  strength: { enabled: true },
});

export function PasswordStrengthProbe({
  initialPassword = "",
}: {
  readonly initialPassword?: string;
}) {
  const control = useEnabled(initialPassword);
  const policy = control.policy();
  const strength = control.strength();
  const feedback = control.feedback();
  return (
    <div>
      <input className="password" {...control.input().getProps()} />
      <span className="password-value">{control.password()}</span>
      <span className="policy-valid">{String(policy.valid)}</span>
      <span className="policy-rules">
        {policy.rules.map((rule) => `${rule.name}:${rule.valid}`).join(",")}
      </span>
      <span className="strength-status">{strength.status}</span>
      <span className="strength-score">{strength.score ?? ""}</span>
      <span className="strength-label">{strength.label ?? ""}</span>
      <span className="strength-number">{strength.asNumber() ?? ""}</span>
      <span className="strength-max">{strength.max}</span>
      <span className="feedback-warning">{feedback.warning ?? ""}</span>
      <span className="feedback-suggestions">{feedback.suggestions.join("|")}</span>
      <span className="suggestions">{control.suggestions().join("|")}</span>
      <button className="password-clear" onClick={() => control.setPassword("")}>
        clear
      </button>
    </div>
  );
}

export function PasswordOverrideProbe() {
  const control = useEnabled("");
  return (
    <input
      className="password"
      {...control.input().getProps({ autoComplete: "current-password", name: "password" })}
    />
  );
}

const useDisabled = createPasswordStrength({
  minLength: 8,
  upper: { enabled: true },
  digit: { enabled: true },
});

export function PasswordPolicyProbe({
  initialPassword = "",
}: {
  readonly initialPassword?: string;
}) {
  const control = useDisabled(initialPassword);
  const policy = control.policy();
  const strength = control.strength();
  const feedback = control.feedback();
  return (
    <div>
      <input className="password" {...control.input().getProps()} />
      <span className="password-value">{control.password()}</span>
      <span className="policy-valid">{String(policy.valid)}</span>
      <span className="policy-rules">
        {policy.rules.map((rule) => `${rule.name}:${rule.valid}`).join(",")}
      </span>
      <span className="strength-status">{strength.status}</span>
      <span className="strength-enabled">{String(strength.enabled)}</span>
      <span className="strength-number">{strength.asNumber() ?? ""}</span>
      <span className="feedback-warning">{feedback.warning ?? ""}</span>
      <span className="suggestions">{control.suggestions().join("|")}</span>
      <button className="password-clear" onClick={() => control.setPassword("")}>
        clear
      </button>
    </div>
  );
}
