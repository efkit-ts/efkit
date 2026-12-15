import type { UiLayoutModule } from "@efkit/ui-platform";
import { Layout } from "@efkit/ui-platform";
import { HomeHero } from "../components/home-hero.tsrx";

/** `exact` keeps the hero to the home page: every other page is also under `/`. */
@Layout(HomeHero, { path: "/", exact: true })
export class HomeLayout implements UiLayoutModule<void> {}
