-- DTU 14: Mutasi kartu antar AE / TL / SM / Partner, dengan BAST mutasi

-- ── Kartu bisa dipegang SM ──
alter table public.dtu_msisdn add column if not exists sm_id uuid references public.dtu_person(id) on delete set null,
  add column if not exists sm_name text, add column if not exists transfer_id uuid;
alter table public.dtu_msisdn drop constraint if exists dtu_msisdn_status_check;
alter table public.dtu_msisdn add constraint dtu_msisdn_status_check check (status in ('uploaded','verified','retur','bast','di_ae','di_sm','delivered','ga','usage'));
create index if not exists dtu_msisdn_sm_idx on public.dtu_msisdn(sm_id, status);

drop policy if exists dtu_msisdn_sel on public.dtu_msisdn;
create policy dtu_msisdn_sel on public.dtu_msisdn for select to authenticated
  using (public.dtu_can_see_card(mdi, branch, tl_id, ae_id, uploader_id) or (sm_id is not null and sm_id = public.dtu_me()));

-- ── Mutasi ──
create table if not exists public.dtu_transfer (
  id uuid primary key default gen_random_uuid(),
  program_id uuid references public.dtu_program(id),
  number text unique, seq int,
  from_type text not null check (from_type in ('ae','tl','sm','mdi')),
  from_person uuid references public.dtu_person(id) on delete set null,
  from_label text,
  to_type text not null check (to_type in ('ae','tl','sm','mdi')),
  to_person uuid references public.dtu_person(id) on delete set null,
  to_label text,
  mdi text, branch text,
  reason text not null default 'redistribusi',
  note text,
  status text not null default 'awaiting' check (status in ('awaiting','approved','rejected','cancelled')),
  initiated_side text not null check (initiated_side in ('from','to')),
  initiated_by uuid, initiated_label text,
  giver_absent boolean not null default false,
  count_sent int not null default 0, count_received int,
  from_confirmed_at timestamptz, to_confirmed_at timestamptz, responded_by uuid, respond_note text,
  verif_code text unique,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.dtu_transfer_item (
  transfer_id uuid not null references public.dtu_transfer(id) on delete cascade,
  msisdn_id uuid not null references public.dtu_msisdn(id),
  received boolean not null default true,
  primary key (transfer_id, msisdn_id)
);
alter table public.dtu_transfer enable row level security;
alter table public.dtu_transfer_item enable row level security;

create or replace function public.dtu_person_under_me(p_person uuid)
returns boolean language sql stable security definer set search_path = public as $$
  -- orang ini bawahan saya? (AE di tim TL saya, atau TL/AE di bawah SM saya)
  select exists (select 1 from public.dtu_person x where x.id = p_person and (
           x.tl_id = public.dtu_me()
        or (public.dtu_my_sm_name() is not null and upper(btrim(x.sm)) = public.dtu_my_sm_name())));
$$;

create or replace function public.dtu_can_see_transfer(t public.dtu_transfer)
returns boolean language sql stable security definer set search_path = public as $$
  select public.dtu_is_spm() or public.dtu_is_circle()
      or t.initiated_by = auth.uid()
      or (public.dtu_me() is not null and (t.from_person = public.dtu_me() or t.to_person = public.dtu_me()
           or public.dtu_person_under_me(t.from_person) or public.dtu_person_under_me(t.to_person)))
      or (t.mdi is not null and (upper(t.mdi) = any(public.dtu_my_mdis()) or upper(t.branch) = any(public.dtu_my_branches())));
$$;
create policy dtu_transfer_sel on public.dtu_transfer for select to authenticated using (public.dtu_can_see_transfer(dtu_transfer));
create policy dtu_transfer_item_sel on public.dtu_transfer_item for select to authenticated
  using (exists (select 1 from public.dtu_transfer t where t.id = transfer_id and public.dtu_can_see_transfer(t)));

create or replace function public.dtu_person_label(p uuid) returns text language sql stable security definer set search_path = public as $$
  select full_name || ' (' || case role when 'ae' then 'AE' when 'tl' then 'TL' else 'SM' end || ' · ' || sales_code || ')' from public.dtu_person where id = p; $$;

-- SM milik seseorang (lewat kolom SM di roster)
create or replace function public.dtu_sm_of(p_person uuid) returns uuid language sql stable security definer set search_path = public as $$
  select s.id from public.dtu_person x
  join public.dtu_person s on s.role = 'sm' and s.status = 'active' and upper(btrim(s.full_name)) = upper(btrim(coalesce(x.sm, (select t.sm from public.dtu_person t where t.id = x.tl_id))))
  where x.id = p_person limit 1; $$;

-- Kartu yang sedang dipegang seseorang dan boleh dipindah (versi dengan guard ada di migrasi 15)
create or replace function public.dtu_holdings(p_person uuid)
returns setof public.dtu_msisdn language plpgsql stable security definer set search_path = public as $$
declare r text;
begin
  select role into r from public.dtu_person where id = p_person;
  return query select m.* from public.dtu_msisdn m
   where m.transfer_id is null and m.ga_date is null and coalesce(m.usage,0) = 0
     and ((r = 'ae' and m.ae_id = p_person and m.status = 'di_ae')
       or (r = 'tl' and m.tl_id = p_person and m.status = 'bast' and m.ae_id is null)
       or (r = 'sm' and m.sm_id = p_person and m.status = 'di_sm'))
   order by m.msisdn;
end $$;

-- Daftar tujuan yang boleh dipilih
create or replace function public.dtu_transfer_targets(p_from uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare g public.dtu_person; v_sm uuid; out jsonb := '[]'::jsonb;
begin
  select * into g from public.dtu_person where id = coalesce(p_from, public.dtu_me());
  if g.id is null then return out; end if;
  if p_from is not null and p_from <> public.dtu_me() and not (public.dtu_is_spm() or public.dtu_person_under_me(p_from)) then raise exception 'Tidak berhak'; end if;
  v_sm := public.dtu_sm_of(g.id);
  if g.role = 'ae' then
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','tl','id',id,'label',full_name,'sub','TL Anda · ' || sales_code)) from public.dtu_person where id = g.tl_id and status='active'), '[]');
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','sm','id',id,'label',full_name,'sub','Sales Manager')) from public.dtu_person where id = v_sm), '[]');
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','ae','id',id,'label',full_name,'sub','AE satu tim · ' || sales_code) order by full_name) from public.dtu_person where tl_id = g.tl_id and role='ae' and status='active' and id <> g.id), '[]');
  elsif g.role = 'tl' then
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','sm','id',id,'label',full_name,'sub','Sales Manager Anda')) from public.dtu_person where id = v_sm), '[]');
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','tl','id',id,'label',full_name,'sub','TL · ' || coalesce(city,'')) order by full_name) from public.dtu_person where role='tl' and status='active' and id <> g.id and upper(btrim(sm)) = upper(btrim(g.sm))), '[]');
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','ae','id',id,'label',full_name,'sub','AE tim Anda · ' || sales_code) order by full_name) from public.dtu_person where tl_id = g.id and status='active'), '[]');
    out := out || coalesce((select jsonb_agg(distinct jsonb_build_object('type','mdi','mdi',mdi,'branch',branch,'label',mdi,'sub','Kembalikan ke Partner · ' || branch)) from public.dtu_holdings(g.id)), '[]');
  elsif g.role = 'sm' then
    out := out || coalesce((select jsonb_agg(jsonb_build_object('type','tl','id',id,'label',full_name,'sub','TL · ' || coalesce(city,'')) order by full_name) from public.dtu_person where role='tl' and status='active' and upper(btrim(sm)) = upper(btrim(g.full_name))), '[]');
    out := out || coalesce((select jsonb_agg(distinct jsonb_build_object('type','mdi','mdi',mdi,'branch',branch,'label',mdi,'sub','Kembalikan ke Partner · ' || branch)) from public.dtu_holdings(g.id)), '[]');
  end if;
  return out;
end $$;

-- Pindahkan kepemilikan kartu dan terbitkan BAST mutasi
create or replace function public.dtu_finalize_transfer(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare t public.dtu_transfer; v_seq int; v_num text; v_ids uuid[]; v_back uuid[]; v_to public.dtu_person; v_status text; r record;
begin
  select * into t from public.dtu_transfer where id = p_id for update;
  select array_agg(msisdn_id) filter (where received), array_agg(msisdn_id) filter (where not received) into v_ids, v_back from public.dtu_transfer_item where transfer_id = t.id;
  update public.dtu_msisdn set transfer_id = null where id = any(v_back);
  -- kurangi alokasi AE yang ditinggalkan kartunya
  for r in select allocation_id, count(*) n from public.dtu_msisdn where id = any(v_ids) and allocation_id is not null group by allocation_id loop
    update public.dtu_allocation set qty = greatest(qty - r.n, 0), status = case when qty - r.n <= 0 then 'cancelled' else status end, updated_at = now() where id = r.allocation_id;
  end loop;
  select * into v_to from public.dtu_person where id = t.to_person;
  v_status := case t.to_type when 'ae' then 'di_ae' when 'tl' then 'bast' when 'sm' then 'di_sm' else 'verified' end;
  perform public.dtu_log_event(v_ids, case t.from_type when 'ae' then 'di_ae' when 'tl' then 'bast' when 'sm' then 'di_sm' else 'verified' end, v_status,
    'Mutasi ' || coalesce(t.from_label,'') || ' → ' || coalesce(t.to_label,'') || ' (' || t.reason || ')');
  update public.dtu_msisdn set
    status = v_status,
    tl_id = case t.to_type when 'tl' then t.to_person when 'ae' then v_to.tl_id when 'sm' then tl_id else null end,
    ae_id = case when t.to_type = 'ae' then t.to_person else null end,
    sm_id = case when t.to_type = 'sm' then t.to_person else null end,
    sm_name = case when t.to_type = 'sm' then v_to.full_name else null end,
    allocation_id = null,
    received_at = case when t.to_type = 'ae' then now() else null end,
    handover_id = case when t.to_type = 'mdi' then null else handover_id end,
    transfer_id = null, updated_at = now()
  where id = any(v_ids);
  perform pg_advisory_xact_lock(hashtext('dtu_mut_' || coalesce(t.program_id::text,'')));
  select coalesce(max(seq),0) + 1 into v_seq from public.dtu_transfer where program_id is not distinct from t.program_id and number is not null;
  v_num := lpad(v_seq::text, 3, '0') || '/DTU-VN/MUT/' || public.dtu_roman(extract(month from now() at time zone 'Asia/Jakarta')::int) || '/' || extract(year from now() at time zone 'Asia/Jakarta')::int;
  update public.dtu_transfer set status = 'approved', number = v_num, seq = v_seq, count_received = coalesce(array_length(v_ids,1),0),
    verif_code = 'MUT-' || upper(substr(md5(random()::text),1,4)) || '-' || upper(substr(md5(random()::text),1,4)), updated_at = now()
  where id = t.id;
  if t.from_person is not null then perform public.dtu_push(array[t.from_person], 'transfer_done', 'BAST mutasi terbit', 'BAST ' || v_num || ': ' || coalesce(array_length(v_ids,1),0) || ' kartu pindah ke ' || t.to_label || '.', '/dtu?tab=mutasi'); end if;
  if t.to_person is not null then perform public.dtu_push(array[t.to_person], 'transfer_done', 'BAST mutasi terbit', 'BAST ' || v_num || ': Anda menerima ' || coalesce(array_length(v_ids,1),0) || ' kartu dari ' || t.from_label || '.', '/dtu?tab=mutasi'); end if;
  return v_num;
end $$;
revoke all on function public.dtu_finalize_transfer(uuid) from public, anon, authenticated;

create or replace function public.dtu_transfer_create(p_to_type text, p_to_person uuid, p_to_mdi text, p_msisdn_ids uuid[], p_reason text, p_note text default null, p_from_person uuid default null, p_giver_absent boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_me public.dtu_person; g public.dtu_person; v_side text; v_allowed jsonb; v_ok boolean; v_ids uuid[]; v_id uuid; v_num text; v_branch text; v_prog uuid;
begin
  select * into v_me from public.dtu_person where id = public.dtu_me();
  if v_me.id is null and not public.dtu_is_spm() then raise exception 'Akun belum terdaftar'; end if;
  select * into g from public.dtu_person where id = coalesce(p_from_person, v_me.id);
  if g.id is null then raise exception 'Pemberi tidak ditemukan'; end if;
  if g.id = v_me.id then v_side := 'from';
  else
    if not (public.dtu_is_spm() or public.dtu_person_under_me(g.id)) then raise exception 'Anda hanya bisa menarik kartu dari bawahan langsung'; end if;
    v_side := 'to';
    if not p_giver_absent and (p_to_person is distinct from v_me.id) then raise exception 'Penarikan hanya ke diri Anda sendiri'; end if;
  end if;
  if coalesce(btrim(p_reason),'') = '' then raise exception 'Alasan wajib dipilih'; end if;
  -- tujuan harus ada di daftar yang diizinkan
  v_allowed := public.dtu_transfer_targets(case when g.id = v_me.id then null else g.id end);
  select exists (select 1 from jsonb_array_elements(v_allowed) e where e->>'type' = p_to_type
           and ((p_to_type = 'mdi' and upper(e->>'mdi') = upper(p_to_mdi)) or (p_to_type <> 'mdi' and (e->>'id')::uuid = p_to_person))) into v_ok;
  if not v_ok and not (v_side = 'to' and p_to_person = v_me.id) then raise exception 'Tujuan mutasi tidak diizinkan untuk pemegang ini'; end if;
  select array_agg(h.id), max(h.branch), max(h.program_id::text)::uuid into v_ids, v_branch, v_prog
    from public.dtu_holdings(g.id) h where h.id = any(p_msisdn_ids) and (p_to_type <> 'mdi' or upper(h.mdi) = upper(p_to_mdi));
  if coalesce(array_length(v_ids,1),0) = 0 then raise exception 'Tidak ada kartu valid yang dipegang pemberi'; end if;
  insert into public.dtu_transfer(program_id, from_type, from_person, from_label, to_type, to_person, to_label, mdi, branch, reason, note, initiated_side, initiated_by, initiated_label, giver_absent, count_sent, from_confirmed_at)
  values (v_prog, g.role, g.id, public.dtu_person_label(g.id), p_to_type, p_to_person,
          case when p_to_type = 'mdi' then p_to_mdi || ' · ' || v_branch else public.dtu_person_label(p_to_person) end,
          case when p_to_type = 'mdi' then upper(p_to_mdi) end, case when p_to_type = 'mdi' then v_branch end,
          p_reason, p_note, v_side, auth.uid(), coalesce(v_me.full_name, (select coalesce(full_name,email) from public.profiles where id = auth.uid())),
          p_giver_absent, array_length(v_ids,1), case when v_side = 'from' then now() end)
  returning id into v_id;
  insert into public.dtu_transfer_item(transfer_id, msisdn_id) select v_id, unnest(v_ids);
  update public.dtu_msisdn set transfer_id = v_id, updated_at = now() where id = any(v_ids);
  if v_side = 'to' and p_giver_absent then
    update public.dtu_transfer set to_confirmed_at = now() where id = v_id;
    v_num := public.dtu_finalize_transfer(v_id);
    return jsonb_build_object('id', v_id, 'status', 'approved', 'number', v_num, 'count', array_length(v_ids,1));
  end if;
  if v_side = 'from' and p_to_person is not null then
    perform public.dtu_push(array[p_to_person], 'transfer_in', 'Mutasi kartu masuk', g.full_name || ' mengirim ' || array_length(v_ids,1) || ' kartu ke Anda. Konfirmasi setelah kartu diterima.', '/dtu?tab=mutasi');
  elsif v_side = 'to' then
    perform public.dtu_push(array[g.id], 'transfer_pull', 'Permintaan tarik kartu', v_me.full_name || ' meminta ' || array_length(v_ids,1) || ' kartu Anda dikembalikan. Konfirmasi di aplikasi.', '/dtu?tab=mutasi');
  end if;
  return jsonb_build_object('id', v_id, 'status', 'awaiting', 'count', array_length(v_ids,1));
end $$;

create or replace function public.dtu_transfer_respond(p_id uuid, p_accept boolean, p_not_received uuid[] default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.dtu_transfer; v_ok boolean; v_num text; v_n int;
begin
  select * into t from public.dtu_transfer where id = p_id for update;
  if t.id is null or t.status <> 'awaiting' then raise exception 'Mutasi tidak menunggu konfirmasi'; end if;
  -- yang konfirmasi adalah pihak yang TIDAK memulai
  if t.initiated_side = 'from' then
    v_ok := (t.to_type <> 'mdi' and t.to_person = public.dtu_me())
         or (t.to_type = 'mdi' and (public.dtu_is_spm() or upper(t.mdi) = any(public.dtu_my_mdis()) or upper(t.branch) = any(public.dtu_my_branches())));
  else
    v_ok := t.from_person = public.dtu_me();
  end if;
  if not v_ok then raise exception 'Hanya pihak penerima/pemberi yang bisa mengonfirmasi'; end if;
  if not p_accept then
    update public.dtu_msisdn set transfer_id = null where transfer_id = t.id;
    update public.dtu_transfer set status = 'rejected', responded_by = auth.uid(), respond_note = p_note, updated_at = now() where id = t.id;
    if t.from_person is not null then perform public.dtu_push(array[t.from_person], 'transfer_reject', 'Mutasi ditolak', 'Mutasi ke ' || t.to_label || ' ditolak. ' || coalesce(p_note,''), '/dtu?tab=mutasi'); end if;
    return jsonb_build_object('status','rejected');
  end if;
  update public.dtu_transfer_item set received = not (msisdn_id = any(coalesce(p_not_received, array[]::uuid[]))) where transfer_id = t.id;
  select count(*) into v_n from public.dtu_transfer_item where transfer_id = t.id and received;
  if v_n = 0 then raise exception 'Minimal satu kartu harus diterima, atau tolak mutasinya'; end if;
  update public.dtu_transfer set responded_by = auth.uid(), respond_note = p_note,
    from_confirmed_at = coalesce(from_confirmed_at, now()), to_confirmed_at = coalesce(to_confirmed_at, now()) where id = t.id;
  v_num := public.dtu_finalize_transfer(t.id);
  return jsonb_build_object('status','approved','number', v_num, 'received', v_n);
end $$;

create or replace function public.dtu_transfer_cancel(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.dtu_transfer;
begin
  select * into t from public.dtu_transfer where id = p_id for update;
  if t.id is null or t.status <> 'awaiting' or not (t.initiated_by = auth.uid() or public.dtu_is_spm()) then raise exception 'Mutasi tidak bisa dibatalkan'; end if;
  update public.dtu_msisdn set transfer_id = null where transfer_id = t.id;
  update public.dtu_transfer set status = 'cancelled', updated_at = now() where id = t.id;
end $$;

-- Stok yang kembali ke Partner: tetapkan TL baru, lalu ikut alur serah terima biasa (BAST)
create or replace function public.dtu_assign_tl(p_ids uuid[], p_tl uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not exists (select 1 from public.dtu_person where id = p_tl and role = 'tl' and status = 'active') then raise exception 'TL tidak aktif'; end if;
  with u as (update public.dtu_msisdn m set tl_id = p_tl, updated_at = now()
             where m.id = any(p_ids) and m.status = 'verified' and m.tl_id is null and m.transfer_id is null
               and (public.dtu_is_spm() or upper(m.mdi) = any(public.dtu_my_mdis()) or upper(m.branch) = any(public.dtu_my_branches()))
             returning m.id)
  select count(*) into n from u;
  perform public.dtu_log_event(array(select id from public.dtu_msisdn where id = any(p_ids) and tl_id = p_tl and status = 'verified'), 'verified', 'verified', 'Dialokasikan ulang ke TL ' || (select full_name from public.dtu_person where id = p_tl));
  if n > 0 then perform public.dtu_push(array[p_tl], 'verified', 'Kartu siap diambil', n || ' kartu SP NICE dialokasikan ke Anda dan siap diambil di MDI.', '/dtu?tab=ambil'); end if;
  return n;
end $$;

-- Dokumen BAST mutasi
create or replace function public.dtu_transfer_doc(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t public.dtu_transfer;
begin
  select * into t from public.dtu_transfer where id = p_id;
  if t.id is null or t.status <> 'approved' then return null; end if;
  if not (coalesce(auth.role(),'') = 'service_role' or public.dtu_can_see_transfer(t)) then raise exception 'Tidak berhak'; end if;
  return jsonb_build_object('transfer', to_jsonb(t),
    'program_name', (select name from public.dtu_program where id = t.program_id),
    'app_url', (select value from public.dtu_setting where key = 'app_url'),
    'from', case when t.from_person is not null then (select jsonb_build_object('name', full_name, 'code', sales_code, 'role', role, 'city', city) from public.dtu_person where id = t.from_person) end,
    'to', case when t.to_person is not null then (select jsonb_build_object('name', full_name, 'code', sales_code, 'role', role, 'city', city) from public.dtu_person where id = t.to_person) end,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('msisdn', m.msisdn, 'handed', i.received, 'mdi', m.mdi) order by i.received desc, m.msisdn), '[]'::jsonb)
              from public.dtu_transfer_item i join public.dtu_msisdn m on m.id = i.msisdn_id where i.transfer_id = t.id));
end $$;

-- Hapus akun: SM yang memegang kartu tidak boleh dihapus
do $$ declare d text; begin
  d := pg_get_functiondef('public.dtu_delete_person(uuid,boolean,text)'::regprocedure);
  d := replace(d, '  elsif p.role = ''tl'' then', '  elsif p.role = ''sm'' and exists (select 1 from public.dtu_msisdn where sm_id = p.id and status = ''di_sm'') then
    raise exception ''SM masih memegang kartu. Pindahkan ke TL atau kembalikan ke Partner dulu.'';
  elsif p.role = ''tl'' then');
  execute d;
end $$;
