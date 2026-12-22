import type { Environment } from "@efkit/ui-platform-ripple/hydration"
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/hydration"
import { useField, useForm, useFormContext, type FormChecks } from "@efkit/ui-ripple/form"
import { SignupSchema } from "./form-schema.js"
import { SignupForm } from "./form-token.js"

export function Fields() @{
	const context = useFormContext(SignupForm)
	const email = useField(SignupForm, "/email")
	const name = useField(SignupForm, "/name")
	<>
		<input class="email" {...context.field("/email").getProps("input:email")} />
		<span class="email-error">{email.value._tag === "Invalid" ? email.value.errors[0] : ""}</span>
		<input class="name" {...context.field("/name").getProps("input")} />
		<span class="name-error">{name.value._tag === "Invalid" ? name.value.errors[0] : ""}</span>
	</>
}

export function FormPage({
	checks,
}: {
	readonly checks?: FormChecks<typeof SignupSchema>
}) @{
	useForm(SignupForm, {
		initialValues: { email: "", name: "" },
		checks,
	})
	<form class="form-page">
		<Fields />
	</form>
}

export function FormPageIn({
	environment,
	checks,
}: {
	readonly environment: Environment
	readonly checks?: FormChecks<typeof SignupSchema> | undefined
}) @{
	RippleUiEnvironment.set(environment)
	<FormPage {...(checks === undefined ? {} : { checks })} />
}
