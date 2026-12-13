import type { TypedToken } from "../types/utils.js";

/** @typeParam T - The value type associated with the symbol at compile time. */
export const createToken: <T>(description: string) => TypedToken<T> = Symbol;
