import { site } from "../../../shared/data";

export async function data() {
  return { site: site.name, visitors: site.visitors };
}

export type Data = Awaited<ReturnType<typeof data>>;
