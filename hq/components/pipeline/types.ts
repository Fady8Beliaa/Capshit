export type Board = { id: number; name: string; sort: number; archived_at: string | null };
export type Stage = { id: number; pipeline_id: number; name: string; color: string | null; sort: number; outcome: "open" | "won" | "lost" };
export type Lead = {
  id: number; pipeline_id: number; stage_id: number; name: string; phone: string | null; instagram: string | null; source_id: number | null;
  request: string | null; qty: number | null; quoted_value: number | null; deposit: number; due_date: string | null; follow_up_on: string | null;
  owner_id: string | null; lost_reason: string | null; won_order_id: number | null; image_paths: string[]; created_at: string; stage_changed_at: string;
};
export type LeadActivity = { id: number; lead_id: number; kind: "note" | "call" | "message" | "stage_change" | "follow_up"; body: string | null; from_stage: number | null; to_stage: number | null; created_by: string | null; created_at: string };
