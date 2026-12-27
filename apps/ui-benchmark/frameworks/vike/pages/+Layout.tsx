import type { ReactNode } from "react";
import { useData } from "vike-react/useData";
import { site } from "../../shared/data";
import { LayoutCounter } from "../components/layout-counter";

export function Layout({ children }: { readonly children: ReactNode }) {
  const data = useData<{ site?: string }>();
  const siteName = data?.site ?? site.name;
  return (
    <div className="app-shell" data-framework="vike">
      <header className="site-header">
        <a className="home-link" href="/">
          {siteName}
        </a>
        <nav className="site-nav">
          <a className="nav-users" href="/users">
            Users
          </a>
          <a className="nav-stream" href="/stream">
            Stream
          </a>
          <a className="nav-action" href="/action">
            Action
          </a>
        </nav>
        <LayoutCounter />
      </header>
      <main className="site-main">{children}</main>
      <footer className="site-footer">{siteName}</footer>
    </div>
  );
}
