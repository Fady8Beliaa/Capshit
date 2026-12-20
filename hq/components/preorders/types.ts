export type POLine = { item_id: number; item: string; color: string; qty: number; unit_price: number | null; left?: number };
export type PO = {
  id: number; ref: string; name: string; phone: string; instagram: string | null; promo_code: string | null; note: string | null;
  status: "new" | "contacted" | "confirmed" | "fulfilled" | "cancelled"; channel?: string; cancel_reason?: string | null; order_id?: number | null;
  created_at: string; updated_at?: string | null; handled_by?: string | null; lines: POLine[]; total?: number | null;
};
export const STATUS: Record<PO["status"], { label: string; color: string }> = {
  new: { label: "New", color: "#FCFC62" }, contacted: { label: "Contacted", color: "#A6CFD5" }, confirmed: { label: "Confirmed", color: "#2E8B57" },
  fulfilled: { label: "Fulfilled", color: "#338ced" }, cancelled: { label: "Cancelled", color: "#FF6B6B" },
};
/** wa.me needs the number with Egypt's country code and no leading 0. */
export const waLink = (phone: string) => `https://wa.me/2${phone.replace(/\D/g, "").replace(/^0/, "")}`;
export const igLink = (ig: string) => `https://instagram.com/${ig.replace(/^@/, "")}`;
