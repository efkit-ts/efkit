import type { PropsWithChildren } from "react";

export default function HeaderShell({ children }: PropsWithChildren) {
  return <div className="docs-header">{children}</div>;
}
