import { uiPayloadId } from "./ui-payload-id.js";

/** The payload as the page carries it: a JSON script, which cannot close its own tag. */
export const uiPayloadScript = (payload: unknown) =>
  `<script id="${uiPayloadId}" type="application/json">${JSON.stringify(payload).replace(/</g, "\\u003c")}</script>`;
