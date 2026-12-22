export type DeclarationKind = "type" | "const" | "enum" | "abstract" | "class" | "function";

export type NamingPolicy = {
  readonly files: string;
  readonly ignore?: string[];
  readonly match: string;
  readonly when?: DeclarationKind;
  readonly allowBarrels?: boolean;
};

export type DeclarationPolicy = {
  readonly files: string;
  readonly allow: DeclarationKind[];
  readonly typeOnlyImports?: boolean;
  readonly nonExecutable?: boolean;
};

export type DependencyPolicy = {
  readonly from: string;
  /** Files `from` selects that the policy leaves alone. */
  readonly ignore?: string[];
  readonly allow?: string[];
  readonly allowTypeOnly?: string[];
  readonly deny?: string[];
};

export type ImportPolicy = DependencyPolicy & {
  readonly typeOnly?: boolean;
};

export type ArchitectureOptions = {
  /** Relative to the nearest package.json; presets default to src. */
  readonly root?: string;
  readonly ignore?: string[];
  readonly locations?:
    | false
    | {
        readonly allow: string[];
        readonly allowBarrels?: boolean;
      };
  readonly naming?: false | NamingPolicy[];
  readonly declarations?: false | DeclarationPolicy[];
  readonly dependencies?: false | DependencyPolicy[];
  readonly imports?:
    | false
    | {
        readonly rules?: ImportPolicy[];
        readonly dynamic?: "allow" | "deny";
        readonly unresolved?: "allow" | "deny";
        readonly outsideRoot?: "allow" | "deny";
        readonly declaredDependencies?: boolean;
        /** Exact development dependencies embedded into the built output. */
        readonly bundledDependencies?: string[];
        /** Specifier prefixes of modules the build generates, such as `virtual:efkit/`; they are not checked. */
        readonly generatedModules?: string[];
        readonly noSelfImport?: boolean;
      };
};
