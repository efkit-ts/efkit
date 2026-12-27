export default async function ErrorTriggerPage(): Promise<never> {
  throw new Error("benchmark failure");
}

export const getConfig = async () => ({ render: "dynamic" }) as const;
