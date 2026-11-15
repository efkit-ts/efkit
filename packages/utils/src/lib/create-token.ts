import type { TypedToken } from "../types/utils.js";

export const createToken: <T>(description: string) => TypedToken<T> = Symbol;
