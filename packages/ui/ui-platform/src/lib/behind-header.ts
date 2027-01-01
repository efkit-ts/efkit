/**
 * A browser asking for the payload of a slot page declared `behind: "shown"` sends the address of
 * the page it shows with this header, so the server renders the slot page over that page.
 */
export const behindHeader = "x-efkit-behind";
