import type { ReactNode } from "react";
import { AppErrorBoundary } from "../components/error-boundary";

export default async function RootElement({ children }: { readonly children: ReactNode }) {
  return (
    <AppErrorBoundary>
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>Efkit UI Benchmark</title>
        </head>
        <body>{children}</body>
      </html>
    </AppErrorBoundary>
  );
}
