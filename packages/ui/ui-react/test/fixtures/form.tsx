import {
  createForm,
  useField,
  useForm,
  useFormContext,
  type FormChecks,
} from "@efkit/ui-react/form";
import { Schema } from "effect";

export const SignupSchema = Schema.Struct({
  email: Schema.NonEmptyString.pipe(Schema.annotateKey({ messageMissingKey: "Email is required" })),
  name: Schema.String,
});

export const SignupForm = createForm(SignupSchema, { mode: "onChange" });

export function Fields() {
  const context = useFormContext(SignupForm);
  const email = useField(SignupForm, "/email");
  const name = useField(SignupForm, "/name");
  return (
    <div>
      <input className="email" {...context.field("/email").getProps("input:email")} />
      <span className="email-error">{email._tag === "Invalid" ? email.errors[0] : ""}</span>
      <input className="name" {...context.field("/name").getProps("input")} />
      <span className="name-error">{name._tag === "Invalid" ? name.errors[0] : ""}</span>
    </div>
  );
}

export function FormPage({
  checks,
}: {
  readonly checks?: FormChecks<typeof SignupSchema> | undefined;
}) {
  useForm(SignupForm, {
    initialValues: { email: "", name: "" },
    checks,
  });
  return (
    <form>
      <Fields />
    </form>
  );
}
