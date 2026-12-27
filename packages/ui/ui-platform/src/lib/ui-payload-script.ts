import { payloadId } from "./ui-payload-id.js";

const escapedLessThan = String.raw`\u003c`;

/** The payload as the page carries it: a JSON script, which cannot close its own tag. */
export const uiPayloadScript = (payload: unknown) => {
  const json = JSON.stringify(payload) as string;
  return `<script id="${payloadId}" type="application/json">${json.includes("<") ? json.replaceAll("<", escapedLessThan) : json}</script>`;
};
