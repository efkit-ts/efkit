import { DialogHost } from "@efkit/ui-ripple";
import { DialogDemo } from "../../../src/modules/site/components/dialog.tsrx";

/** The dialog page in its shell: the provider, then the page that asks. */
export function DialogPage() @{
	<>
		<DialogHost />
		<DialogDemo />
	</>
}
