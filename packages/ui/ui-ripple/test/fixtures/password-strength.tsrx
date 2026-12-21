import { createPasswordStrength } from "@efkit/ui-ripple/password-strength";
import { track } from "ripple";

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
}) @{
  const password = track(initialPassword);
  const control = useEnabled(password);
  <>
    <input
      class="password"
      value={password.value}
      oninput={(event) => (password.value = event.currentTarget.value)}
      {...control.input().getProps()}
    />
    <span class="policy-valid">{String(control.policy().valid)}</span>
    <span class="policy-rules">
      {control.policy().rules.map((rule) => `${rule.name}:${rule.valid}`).join(",")}
    </span>
    <span class="strength-status">{control.strength().status}</span>
    <span class="strength-score">{control.strength().score ?? ""}</span>
    <span class="strength-label">{control.strength().label ?? ""}</span>
    <span class="strength-number">{control.strength().asNumber() ?? ""}</span>
    <span class="strength-max">{control.strength().max}</span>
    <span class="feedback-warning">{control.feedback().warning ?? ""}</span>
    <span class="feedback-suggestions">{control.feedback().suggestions.join("|")}</span>
    <span class="suggestions">{control.suggestions().join("|")}</span>
  </>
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
}) @{
  const password = track(initialPassword);
  const control = useDisabled(password);
  <>
    <input
      class="password"
      value={password.value}
      oninput={(event) => (password.value = event.currentTarget.value)}
      {...control.input().getProps()}
    />
    <span class="policy-valid">{String(control.policy().valid)}</span>
    <span class="policy-rules">
      {control.policy().rules.map((rule) => `${rule.name}:${rule.valid}`).join(",")}
    </span>
    <span class="strength-status">{control.strength().status}</span>
    <span class="strength-enabled">{String(control.strength().enabled)}</span>
    <span class="strength-number">{control.strength().asNumber() ?? ""}</span>
    <span class="feedback-warning">{control.feedback().warning ?? ""}</span>
    <span class="suggestions">{control.suggestions().join("|")}</span>
  </>
}
