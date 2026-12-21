import type { Environment } from "@efkit/ui-platform-ripple/hydration";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/hydration";
import type { DialogHostProps } from "@efkit/ui-ripple/dialog";
import { DialogHost, useRenderDialog } from "@efkit/ui-ripple/dialog";
import type { Dialog } from "@efkit/ui-ripple/dialog";
import { useDialog } from "@efkit/ui-ripple/dialog";
import { Ask } from "./ask.tsrx";

let captured: Dialog | undefined;

export const capturedDialog = () => captured;

/** Sets the page environment and mounts the dialog host with optional view props. */
export function DialogHostIn({ environment, view, options }: { readonly environment: Environment } & DialogHostProps) @{
	RippleUiEnvironment.set(environment);
	<DialogHost view={view} options={options} />
}

/** Sets the page environment, gives the host the custom view, and asks through `useDialog`. */
export function RenderAskIn({ environment }: { readonly environment: Environment }) @{
	RippleUiEnvironment.set(environment);
	useRenderDialog(Ask, { submitLabel: "Yes", cancelLabel: "No" });
	<DialogHost />
}

/** Captures the page's `useDialog()` result for a test to call. */
export function CaptureIn({ environment }: { readonly environment?: Environment }) @{
	if (environment) {
		RippleUiEnvironment.set(environment);
	}
	captured = useDialog();
	<span class="capture-dialog" />
}
