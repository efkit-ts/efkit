"use client";

import { Component, type ReactNode } from "react";

export class AppErrorBoundary extends Component<
  { readonly children: ReactNode },
  { readonly failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <html lang="en">
          <head>
            <meta charSet="utf-8" />
            <title>Efkit UI Benchmark</title>
          </head>
          <body>
            <article className="page error-page">
              <h1 className="error-status">Error 500</h1>
              <p className="error-message">Server Error</p>
            </article>
          </body>
        </html>
      );
    }
    return this.props.children;
  }
}
