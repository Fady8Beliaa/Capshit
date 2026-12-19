-- =====================================================================
-- cap'S,hit HQ: 11 STORAGE  (run after 10-hq-install.sql)
-- A private "receipts" bucket for expense/restock receipts and lead
-- reference images. Only admins can upload, see or replace files; the
-- app shows them through short-lived signed links. Safe to re-run.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 5242880,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "hq receipts: admins read"   on storage.objects;
drop policy if exists "hq receipts: admins upload" on storage.objects;
drop policy if exists "hq receipts: admins update" on storage.objects;
drop policy if exists "hq receipts: admins delete" on storage.objects;

create policy "hq receipts: admins read" on storage.objects
  for select to authenticated using (bucket_id = 'receipts' and public.hq_is_admin());
create policy "hq receipts: admins upload" on storage.objects
  for insert to authenticated with check (bucket_id = 'receipts' and public.hq_is_admin());
create policy "hq receipts: admins update" on storage.objects
  for update to authenticated using (bucket_id = 'receipts' and public.hq_is_admin())
  with check (bucket_id = 'receipts' and public.hq_is_admin());
create policy "hq receipts: admins delete" on storage.objects
  for delete to authenticated using (bucket_id = 'receipts' and public.hq_is_admin());

select id, public, file_size_limit from storage.buckets where id = 'receipts';
