-- Hapus akun permanen (Gmail langsung bisa dipakai di mapping lain) tanpa kehilangan progres.
-- Progres disimpan sebagai snapshot nama/kode di kartu, relasi ke dtu_person menjadi SET NULL,
-- dan tersambung lagi otomatis bila orang didaftarkan ulang dengan Sales Code / email yang sama.

-- ── 1. Snapshot identitas di data progres ──
alter table public.dtu_msisdn add column if not exists tl_name text, add column if not exists tl_code text,
  add column if not exists ae_name text, add column if not exists ae_code text, add column if not exists ae_email_norm text;
alter table public.dtu_allocation add column if not exists ae_name text, add column if not exists ae_code text, add column if not exists tl_name text;
alter table public.dtu_whitelist_batch add column if not exists tl_name text, add column if not exists tl_code text;
alter table public.dtu_bast add column if not exists tl_name text, add column if not exists tl_code text, add column if not exists tl_city text, add column if not exists tl_email text;
alter table public.dtu_case add column if not exists ae_name text, add column if not exists tl_name text;
alter table public.dtu_person_history add column if not exists person_label text;

update public.dtu_msisdn m set tl_name = t.full_name, tl_code = t.sales_code from public.dtu_person t where t.id = m.tl_id and m.tl_name is null;
update public.dtu_msisdn m set ae_name = a.full_name, ae_code = a.sales_code, ae_email_norm = a.email_norm from public.dtu_person a where a.id = m.ae_id and m.ae_name is null;
update public.dtu_allocation x set ae_name = a.full_name, ae_code = a.sales_code from public.dtu_person a where a.id = x.ae_id and x.ae_name is null;
update public.dtu_allocation x set tl_name = t.full_name from public.dtu_person t where t.id = x.tl_id and x.tl_name is null;
update public.dtu_whitelist_batch b set tl_name = t.full_name, tl_code = t.sales_code from public.dtu_person t where t.id = b.tl_id and b.tl_name is null;
update public.dtu_bast b set tl_name = t.full_name, tl_code = t.sales_code, tl_city = t.city, tl_email = t.email from public.dtu_person t where t.id = b.tl_id and b.tl_name is null;
update public.dtu_person_history h set person_label = p.sales_code || ' · ' || p.full_name from public.dtu_person p where p.id = h.person_id and h.person_label is null;

create or replace function public.dtu_msisdn_snapshot() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tl_id is not null and (tg_op = 'INSERT' or new.tl_id is distinct from old.tl_id) then
    select full_name, sales_code into new.tl_name, new.tl_code from public.dtu_person where id = new.tl_id;
  end if;
  if new.ae_id is not null and (tg_op = 'INSERT' or new.ae_id is distinct from old.ae_id) then
    select full_name, sales_code, email_norm into new.ae_name, new.ae_code, new.ae_email_norm from public.dtu_person where id = new.ae_id;
  elsif new.ae_id is null and tg_op = 'UPDATE' and old.ae_id is not null and new.status in ('bast','verified','uploaded','retur') then
    new.ae_name := null; new.ae_code := null; new.ae_email_norm := null;  -- kartu ditarik kembali ke TL
  end if;
  return new;
end $$;
drop trigger if exists dtu_msisdn_snapshot_trg on public.dtu_msisdn;
create trigger dtu_msisdn_snapshot_trg before insert or update of tl_id, ae_id on public.dtu_msisdn for each row execute function public.dtu_msisdn_snapshot();

create or replace function public.dtu_row_tl_snapshot() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tl_id is not null then
    if tg_table_name = 'dtu_bast' then
      select full_name, sales_code, city, email into new.tl_name, new.tl_code, new.tl_city, new.tl_email from public.dtu_person where id = new.tl_id;
    elsif tg_table_name = 'dtu_whitelist_batch' then
      select full_name, sales_code into new.tl_name, new.tl_code from public.dtu_person where id = new.tl_id;
    elsif tg_table_name = 'dtu_allocation' then
      select full_name into new.tl_name from public.dtu_person where id = new.tl_id;
      select full_name, sales_code into new.ae_name, new.ae_code from public.dtu_person where id = new.ae_id;
    elsif tg_table_name = 'dtu_case' then
      select full_name into new.tl_name from public.dtu_person where id = new.tl_id;
      if new.ae_id is not null then select full_name into new.ae_name from public.dtu_person where id = new.ae_id; end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists dtu_bast_snap on public.dtu_bast;
create trigger dtu_bast_snap before insert on public.dtu_bast for each row execute function public.dtu_row_tl_snapshot();
drop trigger if exists dtu_batch_snap on public.dtu_whitelist_batch;
create trigger dtu_batch_snap before insert on public.dtu_whitelist_batch for each row execute function public.dtu_row_tl_snapshot();
drop trigger if exists dtu_alloc_snap on public.dtu_allocation;
create trigger dtu_alloc_snap before insert on public.dtu_allocation for each row execute function public.dtu_row_tl_snapshot();
drop trigger if exists dtu_case_snap on public.dtu_case;
create trigger dtu_case_snap before insert on public.dtu_case for each row execute function public.dtu_row_tl_snapshot();

create or replace function public.dtu_history_label() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.person_label is null then select sales_code || ' · ' || full_name into new.person_label from public.dtu_person where id = new.person_id; end if;
  return new;
end $$;
drop trigger if exists dtu_history_label_trg on public.dtu_person_history;
create trigger dtu_history_label_trg before insert on public.dtu_person_history for each row execute function public.dtu_history_label();

-- ── 2. Relasi ke dtu_person menjadi ON DELETE SET NULL ──
alter table public.dtu_msisdn alter column tl_id drop not null;
alter table public.dtu_whitelist_batch alter column tl_id drop not null;
alter table public.dtu_handover alter column tl_id drop not null;
alter table public.dtu_bast alter column tl_id drop not null;
alter table public.dtu_allocation alter column tl_id drop not null, alter column ae_id drop not null;
alter table public.dtu_person_history alter column person_id drop not null;

do $$
declare r record;
begin
  for r in select con.conname, rel.relname, att.attname
           from pg_constraint con
           join pg_class rel on rel.oid = con.conrelid
           join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
           where con.contype = 'f' and con.confrelid = 'public.dtu_person'::regclass
             and rel.relname in ('dtu_msisdn','dtu_whitelist_batch','dtu_handover','dtu_bast','dtu_allocation','dtu_case','dtu_person','dtu_person_history') loop
    execute format('alter table public.%I drop constraint %I', r.relname, r.conname);
    execute format('alter table public.%I add constraint %I foreign key (%I) references public.dtu_person(id) on delete set null', r.relname, r.conname, r.attname);
  end loop;
end $$;

-- ── 3. Tautkan ulang progres lama saat orang dibuat lagi ──
create or replace function public.dtu_person_relink() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'ae' then
    update public.dtu_msisdn set ae_id = new.id
     where ae_id is null and status in ('delivered','ga','usage')
       and (ae_code = new.sales_code or (new.email_norm is not null and ae_email_norm = new.email_norm));
  elsif new.role = 'tl' then
    update public.dtu_msisdn set tl_id = new.id where tl_id is null and tl_code = new.sales_code;
    update public.dtu_whitelist_batch set tl_id = new.id where tl_id is null and tl_code = new.sales_code;
    update public.dtu_bast set tl_id = new.id where tl_id is null and tl_code = new.sales_code;
  end if;
  return new;
end $$;
drop trigger if exists dtu_person_relink_trg on public.dtu_person;
create trigger dtu_person_relink_trg after insert on public.dtu_person for each row execute function public.dtu_person_relink();

create or replace function public.dtu_person_email_sync() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email_norm is distinct from old.email_norm or new.full_name is distinct from old.full_name or new.sales_code is distinct from old.sales_code then
    if new.role = 'ae' then
      update public.dtu_msisdn set ae_email_norm = new.email_norm, ae_name = new.full_name, ae_code = new.sales_code where ae_id = new.id;
    elsif new.role = 'tl' then
      update public.dtu_msisdn set tl_name = new.full_name, tl_code = new.sales_code where tl_id = new.id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists dtu_person_email_sync_trg on public.dtu_person;
create trigger dtu_person_email_sync_trg after update of email_norm, full_name, sales_code on public.dtu_person for each row execute function public.dtu_person_email_sync();

-- ── 4. Hapus akun permanen ──
create or replace function public.dtu_delete_person(p_id uuid, p_pull_back boolean default false, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.dtu_person; v_me public.dtu_person; v_held int; v_kept int; v_active int; v_label text;
begin
  select * into p from public.dtu_person where id = p_id for update;
  if p.id is null then raise exception 'Akun tidak ditemukan (mungkin sudah dihapus)'; end if;
  select * into v_me from public.dtu_person where id = public.dtu_me();
  if not (public.dtu_is_spm() or (p.role = 'ae' and v_me.role = 'tl' and p.tl_id = v_me.id)) then
    raise exception 'Hanya SPM, atau TL untuk AE di timnya, yang bisa menghapus akun'; end if;
  v_label := coalesce(v_me.full_name, (select coalesce(full_name, email) from public.profiles where id = auth.uid()));

  if p.role = 'ae' then
    select count(*) into v_held from public.dtu_msisdn where ae_id = p.id and status = 'di_ae';
    if v_held > 0 and not p_pull_back then
      raise exception 'AE masih memegang % kartu. Pilih "tarik kartu ke stok TL" untuk melanjutkan.', v_held; end if;
    if v_held > 0 then
      perform public.dtu_log_event(array(select id from public.dtu_msisdn where ae_id = p.id and status = 'di_ae'), 'di_ae', 'bast', 'Ditarik karena akun AE dihapus');
      update public.dtu_allocation set status = 'open' where id in (select allocation_id from public.dtu_msisdn where ae_id = p.id and status = 'di_ae');
      update public.dtu_msisdn set status = 'bast', ae_id = null, allocation_id = null, received_at = null, updated_at = now() where ae_id = p.id and status = 'di_ae';
    end if;
    update public.dtu_allocation a set status = case when exists (select 1 from public.dtu_msisdn x where x.allocation_id = a.id) then 'done' else 'cancelled' end, updated_at = now()
     where a.ae_id = p.id and a.status = 'open';
  elsif p.role = 'tl' then
    select count(*) into v_active from public.dtu_person where tl_id = p.id and status = 'active';
    if v_active > 0 then raise exception 'TL masih punya % AE aktif. Hapus atau pindahkan AE-nya dulu.', v_active; end if;
    select count(*) into v_held from public.dtu_msisdn where tl_id = p.id and status in ('uploaded','verified','bast','di_ae');
    if v_held > 0 then raise exception 'TL masih memegang % kartu yang belum selesai. Selesaikan atau pindahkan kartunya dulu.', v_held; end if;
    if exists (select 1 from public.dtu_handover where tl_id = p.id and status in ('awaiting_tl','awaiting_sender','awaiting_tl_ack')) then
      raise exception 'TL masih punya serah terima yang berjalan'; end if;
  end if;

  select count(*) into v_kept from public.dtu_msisdn where (p.role = 'ae' and ae_id = p.id) or (p.role = 'tl' and tl_id = p.id);
  insert into public.dtu_person_history(person_id, person_label, field, old_value, new_value, changed_by, changed_by_label, source)
  values (null, p.sales_code || ' · ' || p.full_name, 'deleted', coalesce(p.email,'') || ' · ' || p.role, coalesce(p_reason, 'Akun dihapus'), auth.uid(), v_label, case when public.dtu_is_spm() then 'spm' else 'tl' end);
  delete from public.dtu_person where id = p.id;
  return jsonb_build_object('deleted', true, 'progress_kept', v_kept, 'pulled_back', coalesce(case when p.role='ae' then v_held end, 0));
end $$;

create or replace function public.dtu_person_delete_check(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'role', p.role,
    'held', (select count(*) from public.dtu_msisdn where (p.role='ae' and ae_id = p.id and status = 'di_ae') or (p.role='tl' and tl_id = p.id and status in ('uploaded','verified','bast','di_ae'))),
    'done', (select count(*) from public.dtu_msisdn where ((p.role='ae' and ae_id = p.id) or (p.role='tl' and tl_id = p.id)) and status in ('delivered','ga','usage')),
    'active_ae', (select count(*) from public.dtu_person a where a.tl_id = p.id and a.status = 'active'),
    'open_alloc', (select count(*) from public.dtu_allocation a where a.ae_id = p.id and a.status = 'open'))
  from public.dtu_person p where p.id = p_id
    and (public.dtu_is_spm() or (p.role = 'ae' and p.tl_id = public.dtu_me()));
$$;

-- ── 5. Statistik & dokumen memakai snapshot ──
create or replace function public.dtu_stats(p_program uuid, p_group text default 'status')
returns table(k text, k2 text, status text, n bigint) language sql stable as $$
  select case p_group when 'city' then coalesce((select city from public.dtu_person where id = m.tl_id), '(TL dihapus)')
                      when 'tl' then coalesce(m.tl_name || ' · ' || m.tl_code, '-')
                      when 'ae' then m.ae_name
                      when 'mdi' then m.mdi
                      when 'branch' then m.branch else null end as k,
         case p_group when 'ae' then m.tl_name else null end as k2,
         m.status, count(*)
  from public.dtu_msisdn m where m.program_id = p_program group by 1,2,3;
$$;

do $$ declare d text; begin
  d := pg_get_functiondef('public.dtu_bast_doc(uuid,text)'::regprocedure);
  d := replace(d, '''tl'', (select jsonb_build_object(''full_name'', full_name, ''sales_code'', sales_code, ''city'', city, ''email'', email) from public.dtu_person where id = b.tl_id),',
                  '''tl'', coalesce((select jsonb_build_object(''full_name'', full_name, ''sales_code'', sales_code, ''city'', city, ''email'', email) from public.dtu_person where id = b.tl_id), jsonb_build_object(''full_name'', b.tl_name, ''sales_code'', b.tl_code, ''city'', b.tl_city, ''email'', b.tl_email)),');
  execute d;
end $$;

do $$ declare d text; begin
  d := pg_get_functiondef('public.dtu_tl_upsert_ae(uuid,text,text,text,text)'::regprocedure);
  d := replace(d, 'Email ini terdaftar di tim TL lain. Pemindahan antar TL dilakukan SPM.', 'Email ini masih terdaftar di tim TL lain. Minta TL tersebut atau SPM menghapus akunnya dulu, lalu tambahkan lagi di sini. Riwayat kartunya tetap tersimpan.');
  execute d;
end $$;
