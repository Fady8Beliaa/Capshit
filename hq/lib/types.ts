export type Role = "admin" | "staff";

export type Me = {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  titles: string[];
  must_change_password: boolean;
};

export type ListItem = { id: number; name: string; color: string; archived_at: string | null };
export type Source = ListItem & { requires_event: boolean; sort: number };
export type EventRow = ListItem & {
  starts_on: string | null;
  ends_on: string | null;
  location: string | null;
  status: "upcoming" | "active" | "done";
};
export type PayMethod = ListItem & { sort: number; opening_balance: number | null };
export type Tag = ListItem;

export type StockItem = {
  id: number;
  name: string;
  color: string;
  price: number;
  sort: number;
  start_qty: number;
  sold: number;
  kept: number;
  left: number;
  revenue: number | null; // admins only
};

export type Move = {
  id: number;
  item_id: number;
  kind: "sold" | "kept";
  qty: number;
  price: number | null;
  list_price: number | null;
  note: string | null;
  created_at: string;
  order_id: number | null;
  source_id: number | null;
  event_id: number | null;
  pay_method_id: number | null;
  promo_code: string | null;
  staff_id: string | null;
  voided_at: string | null;
  void_reason: string | null;
};
