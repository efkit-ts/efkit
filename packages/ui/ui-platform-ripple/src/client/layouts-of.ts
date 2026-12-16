import type { UiPlan } from "@efkit/ui-platform";
import type { Payload } from "./ui-payload.js";

/** The layouts of the page a payload shows, outermost first. */
export function layoutsOf(plan: UiPlan, payload: Payload) {
  const page = plan.routes.find(({ route }) => route === payload.path)?.page;
  return page ? (plan.chains.get(page) ?? []) : [];
}
