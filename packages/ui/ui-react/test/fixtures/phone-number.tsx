import type { PhoneNumberInput, PhoneNumberOptions } from "@efkit/ui-react/phone-number";
import { usePhoneNumber } from "@efkit/ui-react/phone-number";

export function PhoneNumberProbe({
  defaultValue,
  options,
}: {
  readonly defaultValue?: PhoneNumberInput;
  readonly options?: PhoneNumberOptions | undefined;
}) {
  const control = usePhoneNumber(defaultValue, options);
  return (
    <div>
      <input className="phone-number" {...control.number().getProps()} />
      <select className="phone-country" {...control.country().getProps()}>
        <option value="">--</option>
        <option value="VN">VN</option>
        <option value="US">US</option>
      </select>
      <span className="phone-value">{JSON.stringify(control.value())}</span>
      <span className="phone-format">{control.format()}</span>
      <span className="phone-intl">{control.format("INTERNATIONAL")}</span>
      <span className="phone-national">{control.format("NATIONAL")}</span>
      <span className="phone-rfc3966">{control.format("RFC3966")}</span>
      <span className="phone-valid">{String(control.valid())}</span>
      <span className="phone-number-value">{control.number().value()}</span>
      <span className="phone-country-value">{control.country().value() ?? ""}</span>
      <button className="phone-set-number" onClick={() => control.number().setValue("0901234567")}>
        set number
      </button>
      <button className="phone-set-country" onClick={() => control.country().setValue("VN")}>
        set country
      </button>
    </div>
  );
}
