"use server";

import { counter } from "../../../shared/data";

export async function increment(): Promise<number> {
  counter.value += 1;
  return counter.value;
}
