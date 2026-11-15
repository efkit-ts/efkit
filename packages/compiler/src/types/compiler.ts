export interface CompilerOptions {
  readonly tsconfig?: string;
}

export interface Injection {
  readonly position: number;
  readonly name: string;
  readonly tokens: readonly string[];
}

export interface SourceEdit {
  readonly position: number;
  readonly content: string;
}
