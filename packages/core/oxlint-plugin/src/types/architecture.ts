export type Layer = "domain" | "application" | "infrastructure" | "interface" | "lib";

export type Layout = "module" | "app";

export interface Location {
  readonly layer?: Layer;
  readonly module?: string;
  readonly moduleKind?: "feature" | "infrastructure";
  readonly shared?: "contracts" | "config";
  readonly root: string;
  readonly path: string;
}

export interface Dependency {
  readonly filename: string;
  readonly specifier: string;
  readonly target?: string;
  readonly forbiddenPackages: readonly string[];
  readonly ownPackage?: string;
  readonly declaredPackages?: readonly string[];
  readonly layout: Layout;
}

export interface Violation {
  readonly messageId:
    | "direction"
    | "sourceBoundary"
    | "privateImport"
    | "selfImport"
    | "undeclared"
    | "forbidden"
    | "moduleBoundary"
    | "unverifiable";
  readonly reason: string;
}
