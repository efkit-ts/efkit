import { counter, site } from "../../../shared/data";

export async function data() {
  return { site: site.name, count: counter.value };
}

export type Data = Awaited<ReturnType<typeof data>>;
