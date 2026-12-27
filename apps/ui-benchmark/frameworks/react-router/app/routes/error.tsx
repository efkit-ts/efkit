export function loader(): never {
  throw new Error("benchmark failure");
}

export default function ErrorTriggerPage() {
  return <p>never rendered</p>;
}
