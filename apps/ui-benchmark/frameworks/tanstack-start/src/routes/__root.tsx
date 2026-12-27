import type { ReactNode } from "react";
import { createRootRoute, HeadContent, Link, Outlet, Scripts } from "@tanstack/react-router";
import { site } from "../../../shared/data";
import { LayoutCounter } from "../components/layout-counter";

function RootDocument({
  siteName,
  children,
}: {
  readonly siteName: string;
  readonly children: ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <div className="app-shell" data-framework="tanstack-start">
          <header className="site-header">
            <Link className="home-link" to="/">
              {siteName}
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
          <footer className="site-footer">{siteName}</footer>
        </div>
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { siteName } = Route.useLoaderData();
  return (
    <RootDocument siteName={siteName}>
      <Outlet />
    </RootDocument>
  );
}

function RootError() {
  return (
    <RootDocument siteName={site.name}>
      <article className="page error-page">
        <h1 className="error-status">Error 500</h1>
        <p className="error-message">Server Error</p>
      </article>
    </RootDocument>
  );
}

function RootNotFound() {
  return (
    <RootDocument siteName={site.name}>
      <article className="page error-page">
        <h1 className="error-status">Error 404</h1>
        <p className="error-message">Not Found</p>
      </article>
    </RootDocument>
  );
}

export const Route = createRootRoute({
  loader: () => ({ siteName: site.name }),
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Efkit UI Benchmark" },
    ],
  }),
  component: RootComponent,
  errorComponent: RootError,
  notFoundComponent: RootNotFound,
});
