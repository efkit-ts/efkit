import type { Environment } from "@efkit/ui-platform-ripple/hydration";
import { RippleUiEnvironment, useEffectCallback } from "@efkit/ui-platform-ripple/hydration";
import { Greeter } from "./greeter";

function CallbackButton({ onDone }: { readonly onDone: (value: unknown) => void }) @{
	const call = useEffectCallback(function* (name: string) {
		const greeter = yield* Greeter;
		return greeter.hello(name);
	});
	<button class="callback" onclick={() => void call("Ada").then(onDone)}>run</button>
}

export function CallbackIn({
	environment,
	onDone,
}: {
	readonly environment: Environment;
	readonly onDone: (value: unknown) => void;
}) @{
	RippleUiEnvironment.set(environment);
	<CallbackButton onDone={onDone} />
}
