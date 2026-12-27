export async function data(): Promise<never> {
  throw new Error("benchmark failure");
}

export type Data = Awaited<ReturnType<typeof data>>;
