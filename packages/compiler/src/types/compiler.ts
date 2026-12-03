export interface CompilerOptions {
  readonly tsconfig?: string;
}

/** A `serviceKey(Token)` call in a covered position: the receiver argument goes before `position`. */
export interface ServiceCall {
  /** Offset of the call's closing parenthesis in the module source. */
  readonly position: number;
  /** The call sits in a nested non-arrow function and reads the method's hoisted receiver. */
  readonly hoisted: boolean;
}

/** The `serviceKey` reads of a class's instance methods. */
export interface ServiceAccess {
  /** Distinct token references, in source order. */
  readonly tokens: readonly string[];
  readonly calls: readonly ServiceCall[];
  /** Offsets where a method body needs `const <receiver> = this;` as its first statement. */
  readonly hoists: readonly number[];
  /** A deferred diagnostic: the emitted fact throws when the class is planned as a provider. */
  readonly error?: string;
}

export interface Injection {
  readonly position: number;
  readonly outerPosition?: number;
  readonly name: string;
  readonly tokens: readonly string[];
  readonly error?: string;
  /** Absent when no instance method reads a class through `serviceKey`. */
  readonly services?: ServiceAccess;
}

export interface SourceEdit {
  readonly position: number;
  readonly content: string;
}
