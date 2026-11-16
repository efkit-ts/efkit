export interface CompilerOptions {
  readonly tsconfig?: string;
}

export interface Injection {
  readonly position: number;
  readonly outerPosition?: number;
  readonly name: string;
  readonly tokens: readonly string[];
  readonly error?: string;
}

export interface SourceEdit {
  readonly position: number;
  readonly content: string;
}
