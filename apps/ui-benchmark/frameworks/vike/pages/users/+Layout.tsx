import type { ReactNode } from "react";
import { useData } from "vike-react/useData";

export function Layout({ children }: { readonly children: ReactNode }) {
  const data = useData<{ section?: string }>();
  const section = data?.section ?? "Users";
  return (
    <section className="users-layout" data-section={section}>
      <h2>{section}</h2>
      {children}
    </section>
  );
}
