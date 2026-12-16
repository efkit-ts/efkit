import type { LayoutModule } from "@efkit/ui-platform";
import { Layout } from "@efkit/ui-platform";
import { AppShell } from "../components/app-shell.tsrx";

/** The document every page renders inside: its head carries the generated asset tags. */
@Layout(AppShell, "/")
export class AppLayout implements LayoutModule<void> {}
