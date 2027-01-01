import type { UiPlan } from "../services/ui-server.js";
import type { Payload } from "./payload.js";

/** The layouts of the page a payload shows, outermost first: those of the page behind a slot page. */
export function layoutsOf(plan: UiPlan, payload: Payload) {
  const path = (payload.background ?? payload).path;
  const page = plan.routes.find(({ route }) => route === path)?.page;
  return page ? (plan.chains.get(page) ?? []) : [];
}
