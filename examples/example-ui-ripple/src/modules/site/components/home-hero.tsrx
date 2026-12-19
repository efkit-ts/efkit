import intro from "@assets/img/intro.png";
import type { LayoutProps } from "@efkit/ui-platform";

export function HomeHero({ children }: LayoutProps) @{
	<>
		<section class="hero">
			<img class="intro" src={intro} alt="" width="48" height="48" />
			<h1>Pages, layouts and slots</h1>
			<p>
				This banner is a layout with <code>exact</code>: it wraps the home page and no other page,
				although every page is under <code>/</code>.
			</p>
		</section>
		{children}
		<style>
			.hero {
				margin-bottom: 1.5rem;
				padding: 1.5rem;
				border-radius: 0.75rem;
				background: linear-gradient(120deg, #3558c4, #7a4fd1);
				color: white;
			}
			.hero h1 {
				margin: 0 0 0.5rem;
			}
			.hero p {
				margin: 0;
				opacity: 0.92;
			}
			.hero code {
				background: rgba(255, 255, 255, 0.2);
				padding: 0 0.3rem;
				border-radius: 0.25rem;
			}
		</style>
	</>
}
