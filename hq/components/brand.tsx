import Image from "next/image";

export function Brand({ small = false }: { small?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="grid place-items-center rounded-full bg-white shadow-[2px_2px_0_#000] ring-2 ring-yellow" style={{ width: small ? 34 : 44, height: small ? 34 : 44 }}>
        <Image src="/logo-96.png" alt="" width={small ? 24 : 32} height={small ? 24 : 32} priority />
      </span>
      <span className={small ? "font-head text-lg" : "font-head text-2xl"}>
        cap&apos;S,hit <span className="text-yellow">HQ</span>
      </span>
    </span>
  );
}
