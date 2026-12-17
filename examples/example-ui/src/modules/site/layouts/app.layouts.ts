import type { LayoutHandler } from "@efkit/ui-platform";
import { Layout } from "@efkit/ui-platform";
import { AppShell } from "../components/app-shell.tsrx";
import { VisitorsSlot } from "../slots/visitors.slots.js";

/** The shell every page renders inside: it renders the visitors island in its footer. */
@Layout(AppShell, { path: "/", slots: [VisitorsSlot.slot()] })
export class AppLayout implements LayoutHandler<void> {}
