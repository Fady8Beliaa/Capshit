// Shapes returned by the HQ database kit (hq/supabase/kit/10-hq-install.sql).
export type Role = "admin" | "staff" | "courier";

export type Me = {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  titles: string[];
  is_partner: boolean;
  must_change_password: boolean;
};

/** One cap, as hq_cashier_state() returns it. cost_per_piece is null for staff. */
export type StockItem = {
  id: number;
  name: string;
  price: number;
  color: string;
  total: number; // starting stock + restocks ± adjustments
  left: number;
  sold: number;
  kept: number;
  low_stock_at: number;
  cost_per_piece: number | null;
  reserved?: number; // held for open deliveries
  free?: number;     // left − reserved: what the stand can sell
};

export type Source = { id: number; name: string; needs_event: boolean };
export type EventRow = { id: number; name: string; status: "upcoming" | "active" | "done"; starts_on: string | null; ends_on: string | null };
export type PayMethod = { id: number; name: string };
export type Tag = { id: number; name: string; color: string | null };

/** One history line (a cap inside an order, or an old PIN-page entry). Names, not ids. */
export type Move = {
  move_id: number;
  order_id: number | null;
  created_at: string;
  item_id: number;
  item: string;
  color: string;
  kind: "sold" | "kept";
  qty: number;
  price: number | null;
  list_price: number | null;
  note: string | null;
  source: string | null;
  event: string | null;
  payment_method: string | null;
  staff: string | null; // null = old /inventory PIN page
  promo_code: string | null;
  customer_name: string | null;
  voided_at: string | null;
  void_reason: string | null;
  tags: string[];
  cost_per_piece: number | null; // admins only
};

export type CashierState = {
  status: "ok";
  today: string;
  items: StockItem[];
  sources: Source[];
  events: EventRow[];
  payment_methods: PayMethod[];
  tags: Tag[];
  my_day: { orders: number; units: number; amount: number };
  units_sold_today: number;
  history: Move[];
};
