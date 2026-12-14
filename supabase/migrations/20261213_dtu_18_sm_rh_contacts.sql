-- DTU 18: email SM & RH (opsional) diisi dari form Tambah/Ubah TL & AE. Nama SM/RH mengikuti mapping TL.
create table if not exists public.dtu_rh_contact (
  name text primary key,             -- nama RH persis seperti kolom RH di roster (upper)
  email text, email_norm text,
  updated_by uuid, updated_at timestamptz not null default now()
);
alter table public.dtu_rh_contact enable row level security;
drop policy if exists dtu_rh_contact_sel on public.dtu_rh_contact;
create policy dtu_rh_contact_sel on public.dtu_rh_contact for select to authenticated using (public.dtu_is_spm() or public.dtu_is_circle());

create or replace function public.dtu_spm_set_contacts(p_sm text, p_sm_email text, p_rh text, p_rh_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_sm public.dtu_person; v_res jsonb := '{}'::jsonb; v_norm text;
begin
  if not public.dtu_is_spm() then raise exception 'Hanya SPM'; end if;
  -- SM: buat / perbarui akun SM bila email diisi (nama harus sama dengan kolom SM)
  if nullif(btrim(p_sm),'') is not null and nullif(btrim(p_sm_email),'') is not null then
    select * into v_sm from public.dtu_person where role = 'sm' and upper(btrim(full_name)) = upper(btrim(p_sm)) limit 1;
    if v_sm.id is null or v_sm.email_norm is distinct from public.dtu_email_norm(p_sm_email) then
      perform public.dtu_spm_upsert_sm(v_sm.id, btrim(p_sm), btrim(p_sm_email), v_sm.phone, true);
      v_res := v_res || jsonb_build_object('sm', 'saved');
    end if;
  end if;
  -- RH: simpan kontak email
  if nullif(btrim(p_rh),'') is not null and nullif(btrim(p_rh_email),'') is not null then
    v_norm := public.dtu_email_norm(p_rh_email);
    if v_norm is null then raise exception 'Email RH tidak valid'; end if;
    insert into public.dtu_rh_contact(name, email, email_norm, updated_by, updated_at)
    values (upper(btrim(p_rh)), btrim(p_rh_email), v_norm, auth.uid(), now())
    on conflict (name) do update set email = excluded.email, email_norm = excluded.email_norm, updated_by = excluded.updated_by, updated_at = now()
    where dtu_rh_contact.email_norm is distinct from excluded.email_norm;
    v_res := v_res || jsonb_build_object('rh', 'saved');
  end if;
  return v_res;
end $$;
revoke all on function public.dtu_spm_set_contacts(text,text,text,text) from public, anon;
grant execute on function public.dtu_spm_set_contacts(text,text,text,text) to authenticated;
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='dtu_rh_contact') then
    execute 'alter publication supabase_realtime add table public.dtu_rh_contact'; end if;
end $$;
