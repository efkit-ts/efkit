import { Page } from "@efkit/ui-platform";
import { DialogDemo } from "../components/dialog.tsrx";

/** Asks `alert`, `confirm` and `prompt`; the root layout's `DialogHost` shows them in the browser. */
@Page(DialogDemo, "/dialog")
export class DialogPage {}
