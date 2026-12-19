"use client";
import { createContext, useContext } from "react";
import type { Me } from "@/lib/types";

const Ctx = createContext<Me | null>(null);
export function MeProvider({ me, children }: { me: Me; children: React.ReactNode }) {
  return <Ctx value={me}>{children}</Ctx>;
}
export function useMe(): Me {
  const me = useContext(Ctx);
  if (!me) throw new Error("useMe outside MeProvider");
  return me;
}
