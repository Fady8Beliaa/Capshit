import Link from "next/link";
export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div><h1 className="font-head text-4xl -rotate-2">Oops. Nothing here.</h1><Link href="/" className="mt-4 inline-block font-bold text-yellow underline">Back to HQ</Link></div>
    </main>
  );
}
