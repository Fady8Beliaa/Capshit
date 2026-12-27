// Shapes returned by 24-hq-delivery.sql (hq_deliveries, hq_delivery_refs, hq_delivery_dashboard, hq_returns).
export type DStatus = "confirmed" | "processing" | "out_for_delivery" | "delivered" | "failed" | "returned" | "cancelled";
export type DLine = { item_id: number; item: string; color: string; qty: number; price: number };
export type DEvent = { status: string; note: string | null; proof: string | null; at: string; by: string | null };
export type Delivery = {
  id: number; ref: string; status: DStatus; customer_name: string; phone: string;
  address: string | null; landmark: string | null; maps_url: string | null; preferred_slot: string | null;
  governorate: string | null; zone: string | null; method: string; method_kind: string; courier: string | null; courier_id: number | null;
  scheduled_for: string | null; payment_timing: "cod" | "prepaid"; pay_method: string | null; fee_charged: number;
  courier_cost: number | null; attempts: number; last_fail_reason: string | null; collected: number | null; collected_method: string | null;
  settlement_id: number | null; order_id: number | null; note: string | null; created_at: string; delivered_at: string | null;
  to_collect: number; lines: DLine[] | null; timeline: DEvent[] | null;
};
export type Zone = { id: number; governorate: "Cairo" | "Giza"; name: string; fee: number; eta: string | null; sort: number; archived: boolean };
export type Method = { id: number; name: string; kind: "in_house" | "company" | "ride_hailing" | "pickup"; default_cost: number | null; sort: number; archived: boolean };
export type Courier = { id: number; name: string; phone: string | null; profile_id: string | null; login: string | null; method_id: number | null; pay_per_run: number; active: boolean };
export type Refs = {
  status: "ok"; admin: boolean; zones: Zone[]; methods: Method[]; couriers: Courier[];
  my_courier: { id: number; name: string } | null; settings: Record<string, string> | null; cod_method_id: number | null;
  pay_methods: { id: number; name: string }[];
};

export const STATUS: Record<DStatus, { label: string; color: string }> = {
  confirmed: { label: "Confirmed", color: "#A6CFD5" },
  processing: { label: "Processing", color: "#FCFC62" },
  out_for_delivery: { label: "Out for delivery", color: "#338ced" },
  failed: { label: "Failed", color: "#FF6B6B" },
  delivered: { label: "Delivered", color: "#4ade80" },
  returned: { label: "Returned", color: "#e76624" },
  cancelled: { label: "Cancelled", color: "#8A8D91" },
};
export const OPEN: DStatus[] = ["confirmed", "processing", "out_for_delivery", "failed"];
export const DONE: DStatus[] = ["delivered", "returned", "cancelled"];
/** The valid next steps (same table as the SQL header). Couriers only get out / delivered / failed. */
export const NEXT: Record<DStatus, DStatus[]> = {
  confirmed: ["processing", "cancelled"],
  processing: ["out_for_delivery", "confirmed", "cancelled"],
  out_for_delivery: ["delivered", "failed"],
  failed: ["out_for_delivery", "returned"],
  delivered: [], returned: [], cancelled: [],
};
export const COURIER_MOVES: DStatus[] = ["out_for_delivery", "delivered", "failed"];
export const NEEDS_REASON: DStatus[] = ["failed", "returned", "cancelled"];
export const ACTION: Partial<Record<DStatus, string>> = {
  processing: "Start packing", out_for_delivery: "Out for delivery", delivered: "Delivered", failed: "Failed",
  returned: "Back to us (returned)", cancelled: "Cancel", confirmed: "Back to confirmed",
};

/** wa.me wants Egypt's code (20) and no leading 0: 01012345678 → 201012345678. */
export { waNumber } from "@/components/preorders/types";
import { waNumber } from "@/components/preorders/types";
export const waLink = (phone: string, text?: string) => `https://wa.me/${waNumber(phone)}${text ? "?text=" + encodeURIComponent(text) : ""}`;
export const telLink = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;
export const mapsLink = (d: Pick<Delivery, "maps_url" | "address" | "zone" | "governorate">) =>
  d.maps_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([d.address, d.zone, d.governorate, "Egypt"].filter(Boolean).join(", "))}`;

/** Pre-written WhatsApp messages (lowercase voice). */
export function waMessage(kind: "confirmed" | "out_for_delivery" | "failed" | "delivered", d: Delivery, site: string): string {
  const name = d.customer_name.trim().split(/\s+/)[0] || d.customer_name;
  const total = Math.round(d.to_collect);
  switch (kind) {
    case "confirmed": return confirmedMessage(d);
    case "out_for_delivery": return `Hey ${name}, your caps are out for delivery today. 🛵 The courier will call you before he arrives.${d.payment_timing === "prepaid" ? " It's already paid, so there's nothing to pay." : ` Total to pay: ${total} EGP.`}`;
    case "failed": return `Hey ${name}, we tried to deliver your order #${d.ref}, but we couldn't reach you. When's a good time to try again?`;
    case "delivered": return `Delivered! ✅ Wear it badly. Any problem with your cap? Report it here: ${(site || "https://capshit.vercel.app").replace(/\/$/, "")}/track`;
  }
}

/** The "confirmed" WhatsApp message: one bullet per cap, the fee, the total, where it's going. */
export function confirmedMessage(d: Delivery): string {
  const first = d.customer_name.trim().split(/\s+/)[0] || d.customer_name;
  const money = (n: number) => Math.round(n).toLocaleString("en-US");
  const lines = d.lines ?? [];
  const capsTotal = lines.reduce((a, l) => a + l.qty * l.price, 0);
  const fee = Number(d.fee_charged) || 0;
  const total = capsTotal + fee;
  const caps = lines.length ? lines.map((l) => `• ${l.qty > 1 ? `${l.qty}× ` : ""}${l.item}: ${money(l.qty * l.price)} EGP`).join("\n") : `• Your caps: ${money(capsTotal)} EGP`;
  const pay = d.payment_timing === "prepaid"
    ? `• Total: ${money(total)} EGP. Already paid${d.pay_method ? ` by ${d.pay_method}` : ""}, no funny business.`
    : `• Total: ${money(total)} EGP. Cash on delivery, no funny business.`;
  const pickup = d.method_kind === "pickup" || !d.address;
  const where = pickup
    ? `You're picking it up:\n📍 We'll send you the place and time.`
    : `We're sending it to:\n📍 ${[[d.address, d.landmark ? `(${d.landmark})` : ""].filter(Boolean).join(" "), d.zone, d.governorate].filter(Boolean).join(", ")}`;
  return `Hey ${first} 👀

It's cap'S,hit. Your order is confirmed, and your bad influence is officially on its way. 🧢

Order #${d.ref}:

${caps}
• ${pickup ? "Pickup" : "Delivery"}: ${fee === 0 ? "Free" : `${money(fee)} EGP`}
${pay}

${where}

${pickup ? "Keep your phone close; we'll message you." : "Keep your phone close: the courier will call before he gets to you."}
Something wrong? Tell us now, before your cap ends up on a stranger's head.

Don't leave your bad influence hanging!`;
}

/** Turns an RPC answer into a sentence. */
export function deliveryError(d: { status?: string; field?: string; available?: number; item_id?: number; left?: number; from?: string; to?: string; message?: string } | null, names?: Map<number, string>): string {
  const cap = (id?: number) => (names?.get(id ?? 0) ?? "this cap");
  switch (d?.status) {
    case "not_enough": return `Only ${d.available ?? d.left ?? 0} ${cap(d.item_id)} free right now (the rest are sold or reserved).`;
    case "forbidden": return "Not allowed.";
    case "not_signed_in": return "You're signed out. Sign in again.";
    case "not_found": return "Not found. Refresh.";
    case "locked": return "It's already on the road: edit it before it goes out.";
    case "bad_move": return `Can't go from ${d.from?.replace(/_/g, " ")} to ${d.to?.replace(/_/g, " ")}.`;
    case "already_has_delivery": return "This order already has a delivery.";
    case "already_fulfilled": return "This order is already fulfilled.";
    case "already_cancelled": return "This order is cancelled.";
    case "nothing_to_settle": return "Nothing to settle: no cash runs waiting.";
    case "invalid": return ({
      reason: "Give a reason.", address: "Add the area and address.", method: "Pick a method.", courier: "Pick an active courier.",
      payment: "Pick how they pay.", lines: "Set a price for every cap.", collected_method: "Pick how the money was collected.",
      to_method: "Pick where the money went.", amount: "Check the amounts.", zone: "Pick an area.", name: "Add the name.",
      phone: "Check the phone number.", source: "Pick a source.", resolution: "Pick how it was resolved.", refund: "Add the refund amount and method.", item: "Pick the cap.",
    } as Record<string, string>)[d.field ?? ""] ?? "Check the fields.";
    default: return d?.message ? `Couldn't save: ${d.message}` : "Couldn't save. Try again.";
  }
}

/** The delivery RPCs don't exist until 24-hq-delivery.sql is run. */
export const notInstalled = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "PGRST202" || /Could not find the function/i.test(e.message ?? ""));

/** Today's date in Cairo, YYYY-MM-DD. */
export const cairoToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
