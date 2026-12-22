import type { LayoutProps } from "@efkit/ui-platform-react";
import intro from "@assets/img/react-intro.png";

export function HomeHero({ children }: LayoutProps) {
  return (
    <section className="hero">
      <img className="intro" src={intro} alt="" width="48" height="48" />
      <h1>Pages, layouts and slots</h1>
      <p>
        This banner is a layout with <code>exact</code>: it wraps the home page and no other page,
        although every page is under <code>/</code>.
      </p>
      {children}
    </section>
  );
}
