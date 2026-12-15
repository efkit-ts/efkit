import { makeUseUi } from "../decorators/make-use-ui.js";
import { UiClientModule } from "./ui-client.module.js";

/** `@UseUi` as the browser has it: the same declaration, and none of what serves it. */
export const UseUi = makeUseUi({ module: UiClientModule });
