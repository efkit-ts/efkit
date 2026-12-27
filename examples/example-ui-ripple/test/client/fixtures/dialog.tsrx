import type { Environment } from "@efkit/ui-platform-ripple/hydration"
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/hydration"
import { DialogHost, DialogView } from "@efkit/ui-ripple/dialog"
import { DialogDemo } from "../../../src/modules/site/components/dialog.tsrx"

/** The dialog page in its shell: the provider, then the page that asks. */
export function DialogPage({ environment }: { readonly environment: Environment }) @{
	RippleUiEnvironment.set(environment)
	<>
		<DialogHost view={DialogView} />
		<DialogDemo />
	</>
}
