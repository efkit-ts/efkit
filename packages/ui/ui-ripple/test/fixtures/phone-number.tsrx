import type { PhoneNumberInput, PhoneNumberOptions } from "@efkit/ui-ripple/phone-number";
import { usePhoneNumber } from "@efkit/ui-ripple/phone-number";

export function PhoneNumberProbe({
  defaultValue,
  options,
}: {
  readonly defaultValue?: PhoneNumberInput;
  readonly options?: PhoneNumberOptions | undefined;
}) @{
  const control = usePhoneNumber(defaultValue, options);
  <>
    <input class="phone-number" {...control.number().getProps()} />
    <select class="phone-country" {...control.country().getProps()}>
      <option value="">--</option>
      <option value="VN">VN</option>
      <option value="US">US</option>
    </select>
    <span class="phone-value">{JSON.stringify(control.value())}</span>
    <span class="phone-format">{control.format()}</span>
    <span class="phone-intl">{control.format("INTERNATIONAL")}</span>
    <span class="phone-national">{control.format("NATIONAL")}</span>
    <span class="phone-rfc3966">{control.format("RFC3966")}</span>
    <span class="phone-valid">{String(control.valid())}</span>
    <span class="phone-number-value">{control.number().value()}</span>
    <span class="phone-country-value">{control.country().value() ?? ""}</span>
    <button class="phone-set-number" onclick={() => control.number().setValue("0901234567")}>
      set number
    </button>
    <button class="phone-set-country" onclick={() => control.country().setValue("VN")}>
      set country
    </button>
  </>
}
