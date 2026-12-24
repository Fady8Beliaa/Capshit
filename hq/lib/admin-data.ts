"use client";
import { createClient } from "@/lib/supabase/client";

// Admin-only reads straight from the kit's tables (row-level security lets admins read them).
export type Opt = { id: number; name: string; archived_at?: string | null };
export type Category = Opt & { kind: "expense" | "income"; color: string | null; is_stock: boolean };
export type Member = { id: string; display_name: string; username: string; is_partner: boolean; active: boolean };
export type EventOpt = Opt & { status: string; starts_on: string | null };
export type TagOpt = Opt & { color: string | null };
export type Refs = {
  pays: Opt[]; categories: Category[]; events: EventOpt[]; members: Member[]; tags: TagOpt[]; sources: Opt[];
};

export async function loadRefs(): Promise<Refs> {
  const sb = createClient();
  const [p, c, e, m, t, s] = await Promise.all([
    sb.from("payment_methods").select("id,name,archived_at").order("sort").order("id"),
    sb.from("money_categories").select("id,name,kind,color,is_stock,archived_at").order("kind").order("sort").order("id"),
    sb.from("events").select("id,name,status,starts_on").order("starts_on", { ascending: false, nullsFirst: false }),
    sb.from("profiles").select("id,display_name,username,is_partner,active").order("display_name"),
    sb.from("tags").select("id,name,color,archived_at").order("name"),
    sb.from("sources").select("id,name,archived_at").order("sort").order("id"),
  ]);
  const err = p.error || c.error || e.error || m.error || t.error || s.error;
  if (err) throw new Error(err.message);
  // the delivery method that holds cash collected by couriers reads as "With couriers" everywhere in Money
  const pays = (p.data as Opt[]).map((x) => (x.name.toLowerCase() === "courier cash (cod)" ? { ...x, name: "With couriers (COD)" } : x));
  return { pays, categories: c.data as Category[], events: e.data as EventOpt[], members: m.data as Member[], tags: t.data as TagOpt[], sources: s.data as Opt[] };
}

export const live = <T extends { archived_at?: string | null }>(xs: T[]) => xs.filter((x) => !x.archived_at);
export const nameOf = (xs: { id: number | string; name?: string; display_name?: string }[], id: unknown) => {
  const x = xs.find((v) => String(v.id) === String(id));
  return x ? (x.name ?? x.display_name ?? "") : "";
};

/** Receipts and lead images: private bucket "receipts", admins only. Returns the stored path. */
export async function uploadFile(file: File, folder: string): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new Error("That file is over 5 MB.");
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await createClient().storage.from("receipts").upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (error) throw new Error("Upload failed: " + error.message);
  return path;
}

/** Opens a private file through a link that works for 5 minutes. */
export async function openFile(path: string) {
  const { data, error } = await createClient().storage.from("receipts").createSignedUrl(path, 300);
  if (error || !data) throw new Error("Couldn't open the file.");
  window.open(data.signedUrl, "_blank", "noopener");
}

/** Saves the tags on one entry (replaces what was there). */
export async function setTags(entity: string, entityId: number, tagIds: number[]) {
  const sb = createClient();
  await sb.from("taggings").delete().eq("entity", entity).eq("entity_id", entityId);
  if (tagIds.length) {
    const { error } = await sb.from("taggings").insert(tagIds.map((t) => ({ tag_id: t, entity, entity_id: entityId })));
    if (error) throw new Error(error.message);
  }
}
