export type POLine = { item_id: number; item: string; color: string; qty: number; unit_price: number | null; left?: number };
export type PO = {
  id: number; ref: string; name: string; phone: string; instagram: string | null; promo_code: string | null; note: string | null;
  status: "new" | "contacted" | "confirmed" | "fulfilled" | "cancelled"; channel?: string; cancel_reason?: string | null; order_id?: number | null;
  created_at: string; updated_at?: string | null; handled_by?: string | null; lines: POLine[]; total?: number | null;
  // delivery (24-hq-delivery.sql; missing before it's run)
  fulfillment?: "pickup" | "delivery"; zone_id?: number | null; zone?: string | null; governorate?: string | null; address?: string | null;
  landmark?: string | null; maps_url?: string | null; preferred_slot?: string | null; pay_preference?: string | null; delivery_fee?: number | null;
  delivery_id?: number | null; delivery_status?: string | null;
};
export const PAY_PREF: Record<string, string> = {
  cash_on_delivery: "Cash on delivery", instapay_on_delivery: "InstaPay on delivery", wallet_on_delivery: "Wallet on delivery", prepaid_instapay: "Pay first by InstaPay",
};
export const STATUS: Record<PO["status"], { label: string; color: string }> = {
  new: { label: "New", color: "#FCFC62" }, contacted: { label: "Contacted", color: "#A6CFD5" }, confirmed: { label: "Confirmed", color: "#2E8B57" },
  fulfilled: { label: "Fulfilled", color: "#338ced" }, cancelled: { label: "Cancelled", color: "#FF6B6B" },
};
/** wa.me needs the number with Egypt's country code (20) and no leading 0: 01012345678 → 201012345678. */
export const waNumber = (phone: string) => { const d = phone.replace(/\D/g, ""); return /^20\d{10}$/.test(d) ? d : "20" + d.replace(/^0/, "") };
export const waLink = (phone: string) => `https://wa.me/${waNumber(phone)}`;
export const igLink = (ig: string) => `https://instagram.com/${ig.replace(/^@/, "")}`;
