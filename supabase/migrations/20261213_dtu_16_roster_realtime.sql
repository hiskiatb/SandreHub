-- DTU 16: dashboard Roster ikut berubah saat TL menambah/mengubah/menonaktifkan AE di HP
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'dtu_person') then
    execute 'alter publication supabase_realtime add table public.dtu_person';
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'dtu_roster_upload') then
    execute 'alter publication supabase_realtime add table public.dtu_roster_upload';
  end if;
end $$;
-- agar event DELETE membawa id baris
alter table public.dtu_person replica identity full;

-- kolom "Terakhir diubah" selalu akurat, apa pun RPC yang mengubah baris
create or replace function public.dtu_person_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists dtu_person_touch_trg on public.dtu_person;
create trigger dtu_person_touch_trg before update on public.dtu_person for each row execute function public.dtu_person_touch();
