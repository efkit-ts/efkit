import type { ReactNode } from "react";
import { Link } from "waku";
import { site } from "../../../shared/data";
import { LayoutCounter } from "../components/layout-counter";

export default async function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <div className="app-shell" data-framework="waku">
      <title>Efkit UI Benchmark</title>
      <header className="site-header">
        <Link className="home-link" to="/">
          {site.name}
        </Link>
        <nav className="site-nav">
          <Link className="nav-users" to="/users">
            Users
          </Link>
          <Link className="nav-stream" to="/stream">
            Stream
          </Link>
          <Link className="nav-action" to="/action">
            Action
          </Link>
        </nav>
        <LayoutCounter />
      </header>
      <main className="site-main">{children}</main>
      <footer className="site-footer">{site.name}</footer>
    </div>
  );
}

export const getConfig = async () => ({ render: "dynamic" }) as const;
