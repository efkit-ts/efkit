import { payloadPath } from "./payload-path.js";

/** The address of a page's payload: `/users/2?tab=a` is `payloadPath` + `users/2?tab=a`. */
export function payloadUrl(pathname: string, search = ""): string {
  return `${payloadPath}${pathname.replace(/^\//, "")}${search}`;
}
