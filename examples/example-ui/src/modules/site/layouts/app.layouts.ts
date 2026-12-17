import type { LayoutHandler } from "@efkit/ui-platform";
import { Layout } from "@efkit/ui-platform";
import { AppShell } from "../components/app-shell.tsrx";

/** The shell every page renders inside: it renders the visitors island in its footer. */
@Layout(AppShell, { path: "/", slots: ["visitors"] })
export class AppLayout implements LayoutHandler<void> {}
