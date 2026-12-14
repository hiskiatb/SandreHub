-- ============================================================================
-- DTU Vanity Number — skema dasar (tabel, helper akses, RLS baca)
-- Semua penulisan lewat RPC SECURITY DEFINER (file 02..04). Tidak ada policy
-- INSERT/UPDATE/DELETE untuk klien.
-- ============================================================================

create table if not exists public.dtu_program (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  period text not null,
  status text not null default 'active' check (status in ('active','closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.dtu_setting (
  key text primary key,
  value text,
  updated_at timestamptz not null default now()
);

-- ── Roster TL & AE ─────────────────────────────────────────────────────────
create table if not exists public.dtu_person (
  id uuid primary key default gen_random_uuid(),
  sales_code text not null unique,
  full_name text not null,
  role text not null check (role in ('tl','ae')),
  tl_id uuid references public.dtu_person(id),
  sm text, rh text, city text,
  email text, email_norm text,
  phone text, agency text,
  status text not null default 'active' check (status in ('active','inactive')),
  auth_user_id uuid unique,
  linked_at timestamptz,
  source text not null default 'upload' check (source in ('upload','tl')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists dtu_person_email_norm_idx on public.dtu_person(email_norm);
create index if not exists dtu_person_tl_idx on public.dtu_person(tl_id);

create table if not exists public.dtu_person_history (
  id bigserial primary key,
  person_id uuid not null references public.dtu_person(id) on delete cascade,
  field text not null,
  old_value text, new_value text,
  changed_by uuid, changed_by_label text,
  source text,
  at timestamptz not null default now()
);

create table if not exists public.dtu_roster_upload (
  id uuid primary key default gen_random_uuid(),
  file_name text, mode text,
  n_new int, n_changed int, n_moved int, n_inactive int, n_error int,
  uploaded_by uuid, uploaded_at timestamptz not null default now()
);

-- ── Whitelist & kartu ──────────────────────────────────────────────────────
create table if not exists public.dtu_whitelist_batch (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.dtu_program(id),
  mdi text not null, branch text not null,
  tl_id uuid not null references public.dtu_person(id),
  uploaded_by uuid not null, uploaded_by_role text, uploaded_by_name text, uploaded_by_email text,
  file_name text, n_rows int,
  created_at timestamptz not null default now()
);

create table if not exists public.dtu_handover (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.dtu_program(id),
  tl_id uuid not null references public.dtu_person(id),
  sender_id uuid not null,               -- akun pengunggah whitelist
  mdi text not null, branch text not null,
  status text not null default 'awaiting_sender'
    check (status in ('awaiting_tl','awaiting_sender','awaiting_tl_ack','approved','cancelled')),
  expected_count int not null default 0,
  tl_count int,
  round int not null default 1,
  last_note text,
  bast_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dtu_bast (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  seq int not null,
  program_id uuid not null references public.dtu_program(id),
  handover_id uuid not null references public.dtu_handover(id),
  tl_id uuid not null references public.dtu_person(id),
  sender_id uuid not null,
  mdi text not null, branch text not null,
  expected_count int not null, handed_count int not null,
  verif_code text not null unique,
  tl_confirmed_at timestamptz, sender_confirmed_at timestamptz,
  claim_at timestamptz, claim_by uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.dtu_allocation (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.dtu_program(id),
  tl_id uuid not null references public.dtu_person(id),
  ae_id uuid not null references public.dtu_person(id),
  qty int not null check (qty > 0),
  status text not null default 'open' check (status in ('open','done','cancelled')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dtu_msisdn (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.dtu_program(id),
  msisdn text not null check (msisdn ~ '^628[0-9]{8,12}$'),
  batch_id uuid not null references public.dtu_whitelist_batch(id),
  mdi text not null, branch text not null,
  uploader_id uuid not null,
  tl_id uuid not null references public.dtu_person(id),
  ae_id uuid references public.dtu_person(id),
  allocation_id uuid references public.dtu_allocation(id),
  status text not null default 'uploaded'
    check (status in ('uploaded','verified','retur','bast','di_ae','delivered','ga','usage')),
  handover_id uuid references public.dtu_handover(id),
  bast_id uuid references public.dtu_bast(id),
  verified_by uuid, verified_at timestamptz,
  retur_reason text, retur_note text, retur_at timestamptz,
  replaces_id uuid references public.dtu_msisdn(id),
  replaced_by_id uuid references public.dtu_msisdn(id),
  received_at timestamptz, received_by_tl boolean default false,
  ftth_customer_no text, delivered_at timestamptz,
  ga_date date, usage numeric, ga_before_delivery boolean not null default false,
  ga_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (program_id, msisdn)
);
create index if not exists dtu_msisdn_tl_idx on public.dtu_msisdn(tl_id, status);
create index if not exists dtu_msisdn_ae_idx on public.dtu_msisdn(ae_id, status);
create index if not exists dtu_msisdn_mdi_idx on public.dtu_msisdn(mdi, branch);
create index if not exists dtu_msisdn_uploader_idx on public.dtu_msisdn(uploader_id);
create index if not exists dtu_msisdn_msisdn_idx on public.dtu_msisdn(msisdn);

create table if not exists public.dtu_handover_item (
  handover_id uuid not null references public.dtu_handover(id) on delete cascade,
  msisdn_id uuid not null references public.dtu_msisdn(id),
  handed boolean not null default true,
  primary key (handover_id, msisdn_id)
);

create table if not exists public.dtu_handover_log (
  id bigserial primary key,
  handover_id uuid not null references public.dtu_handover(id) on delete cascade,
  round int, action text, count int, note text,
  actor uuid, actor_label text,
  at timestamptz not null default now()
);

create table if not exists public.dtu_case (
  id uuid primary key default gen_random_uuid(),
  program_id uuid references public.dtu_program(id),
  type text not null check (type in ('selisih_terima','kartu_invalid','ga_sebelum_delivery','lainnya')),
  tl_id uuid references public.dtu_person(id),
  ae_id uuid references public.dtu_person(id),
  allocation_id uuid references public.dtu_allocation(id),
  msisdn_id uuid references public.dtu_msisdn(id),
  note text,
  status text not null default 'open' check (status in ('open','resolved')),
  resolution text, resolved_by uuid, resolved_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.dtu_event (
  id bigserial primary key,
  msisdn_id uuid references public.dtu_msisdn(id) on delete cascade,
  from_status text, to_status text,
  actor uuid, actor_label text, note text,
  at timestamptz not null default now()
);
create index if not exists dtu_event_msisdn_idx on public.dtu_event(msisdn_id);
create index if not exists dtu_event_at_idx on public.dtu_event(at);

create table if not exists public.dtu_ga_upload (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.dtu_program(id),
  data_date date, file_name text,
  n_rows int default 0, n_matched int default 0, n_unmatched int default 0,
  n_ga int default 0, n_usage int default 0, n_ga_before_delivery int default 0,
  uploaded_by uuid, uploaded_at timestamptz not null default now()
);

-- ── Notifikasi & email ─────────────────────────────────────────────────────
create table if not exists public.dtu_notification (
  id uuid primary key default gen_random_uuid(),
  person_id uuid references public.dtu_person(id) on delete cascade,
  kind text not null, title text not null, body text, url text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists dtu_notification_person_idx on public.dtu_notification(person_id, created_at desc);

create table if not exists public.dtu_push_subscription (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.dtu_person(id) on delete cascade,
  endpoint text not null unique, p256dh text not null, auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create table if not exists public.dtu_email_cc (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('retur','awaiting_sender','bast','daily_report')),
  cc_type text not null check (cc_type in ('fixed','auto')),
  value text not null,   -- fixed: alamat email; auto: 'spm' | 'admin_circle' | 'sender' | 'tl'
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (kind, cc_type, value)
);

create table if not exists public.dtu_email_outbox (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  ref_id uuid,
  status text not null default 'pending' check (status in ('pending','sent','failed','skipped')),
  to_emails text[], cc_emails text[], subject text,
  error text, attempts int not null default 0,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists dtu_email_outbox_status_idx on public.dtu_email_outbox(status, created_at);

-- ============================================================================
-- Helper
-- ============================================================================
create or replace function public.dtu_email_norm(p text)
returns text language sql immutable as $$
  select case
    when p is null or btrim(p) = '' then null
    when lower(split_part(btrim(p), '@', 2)) in ('gmail.com','googlemail.com')
      then replace(lower(split_part(btrim(p), '@', 1)), '.', '') || '@gmail.com'
    else lower(btrim(p)) end;
$$;

create or replace function public.dtu_norm_msisdn(p text)
returns text language sql immutable as $$
  -- ambil nomor dari isi QR (bisa "08xx|ICCID" atau menyambung ICCID)
  with d as (select regexp_replace(split_part(coalesce(p,''), '|', 1), '\D', '', 'g') as s),
       m as (select coalesce(substring(s from '(?:62|0)8[0-9]{8,11}'), s) as s from d)
  select case when s like '0%' then '62' || substr(s, 2)
              when s like '8%' then '62' || s
              else s end from m;
$$;

create or replace function public.dtu_roles()
returns text[] language sql stable security definer set search_path = public as $$
  select public.my_roles();
$$;

create or replace function public.dtu_has(p_role text)
returns boolean language sql stable security definer set search_path = public as $$
  select p_role = any(public.my_roles());
$$;

create or replace function public.dtu_is_spm()
returns boolean language sql stable security definer set search_path = public as $$
  select 'spm_sumatera' = any(public.my_roles());
$$;

create or replace function public.dtu_is_circle()
returns boolean language sql stable security definer set search_path = public as $$
  select 'admin_circle' = any(public.my_roles());
$$;

create or replace function public.dtu_my_mdis()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct upper(btrim(m.mdi))), array[]::text[])
  from public.mf_dse_admin_partner_emails e
  join public.mf_dse_admin_partner_mapping m on m.id = e.mapping_id
  where e.active and m.active
    and lower(btrim(e.email)) = lower(btrim(auth.email()))
    and 'admin_partner' = any(public.my_roles());
$$;

create or replace function public.dtu_my_branches()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct upper(btrim(m.branch))), array[]::text[])
  from public.mf_dse_admin_area_emails e
  join public.mf_dse_admin_area_mapping m on m.id = e.mapping_id
  where e.active and m.active
    and lower(btrim(e.email)) = lower(btrim(auth.email()))
    and 'admin_area' = any(public.my_roles());
$$;

-- branch -> MDI (setiap branch tepat satu MDI di mf_dse_database)
create or replace function public.dtu_branch_mdi(p_branch text)
returns text language sql stable security definer set search_path = public as $$
  select upper(btrim(mdi)) from public.mf_dse_database
  where upper(btrim(branch)) = upper(btrim(p_branch)) and mdi is not null and coalesce(is_revoked,false) = false
  group by upper(btrim(mdi)) order by count(*) desc limit 1;
$$;

create or replace function public.dtu_me()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.dtu_person where auth_user_id = auth.uid() and status = 'active' limit 1;
$$;

create or replace function public.dtu_my_tl()
returns uuid language sql stable security definer set search_path = public as $$
  select tl_id from public.dtu_person where auth_user_id = auth.uid() and status = 'active' limit 1;
$$;

create or replace function public.dtu_me_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.dtu_person where auth_user_id = auth.uid() and status = 'active' limit 1;
$$;

-- Boleh melihat kartu ini?
create or replace function public.dtu_can_see_card(p_mdi text, p_branch text, p_tl uuid, p_ae uuid, p_uploader uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.dtu_is_spm() or public.dtu_is_circle()
      or p_uploader = auth.uid()
      or upper(p_mdi) = any(public.dtu_my_mdis())
      or upper(p_branch) = any(public.dtu_my_branches())
      or (public.dtu_me() is not null and (p_tl = public.dtu_me() or p_ae = public.dtu_me()));
$$;

-- Akses dashboard DTU (admin_mc sengaja tidak termasuk)
create or replace function public.dtu_is_dashboard_user()
returns boolean language sql stable security definer set search_path = public as $$
  select public.my_roles() && array['spm_sumatera','admin_circle','admin_partner','admin_area'];
$$;

-- ============================================================================
-- RLS (baca saja)
-- ============================================================================
alter table public.dtu_program enable row level security;
alter table public.dtu_setting enable row level security;
alter table public.dtu_person enable row level security;
alter table public.dtu_person_history enable row level security;
alter table public.dtu_roster_upload enable row level security;
alter table public.dtu_whitelist_batch enable row level security;
alter table public.dtu_handover enable row level security;
alter table public.dtu_handover_item enable row level security;
alter table public.dtu_handover_log enable row level security;
alter table public.dtu_bast enable row level security;
alter table public.dtu_allocation enable row level security;
alter table public.dtu_msisdn enable row level security;
alter table public.dtu_case enable row level security;
alter table public.dtu_event enable row level security;
alter table public.dtu_ga_upload enable row level security;
alter table public.dtu_notification enable row level security;
alter table public.dtu_push_subscription enable row level security;
alter table public.dtu_email_cc enable row level security;
alter table public.dtu_email_outbox enable row level security;

drop policy if exists dtu_program_sel on public.dtu_program;
create policy dtu_program_sel on public.dtu_program for select to authenticated
  using (public.dtu_is_dashboard_user() or public.dtu_me() is not null);

drop policy if exists dtu_setting_sel on public.dtu_setting;
create policy dtu_setting_sel on public.dtu_setting for select to authenticated
  using (public.dtu_is_spm());

drop policy if exists dtu_person_sel on public.dtu_person;
create policy dtu_person_sel on public.dtu_person for select to authenticated using (
  public.dtu_is_spm() or public.dtu_is_circle()
  or ((public.dtu_has('admin_partner') or public.dtu_has('admin_area')) and role = 'tl' and status = 'active')
  or auth_user_id = auth.uid()
  or (public.dtu_me() is not null and (tl_id = public.dtu_me() or id = public.dtu_my_tl()))
);

drop policy if exists dtu_person_history_sel on public.dtu_person_history;
create policy dtu_person_history_sel on public.dtu_person_history for select to authenticated using (public.dtu_is_spm());

drop policy if exists dtu_roster_upload_sel on public.dtu_roster_upload;
create policy dtu_roster_upload_sel on public.dtu_roster_upload for select to authenticated using (public.dtu_is_spm());

drop policy if exists dtu_batch_sel on public.dtu_whitelist_batch;
create policy dtu_batch_sel on public.dtu_whitelist_batch for select to authenticated
  using (public.dtu_can_see_card(mdi, branch, tl_id, null, uploaded_by));

drop policy if exists dtu_msisdn_sel on public.dtu_msisdn;
create policy dtu_msisdn_sel on public.dtu_msisdn for select to authenticated
  using (public.dtu_can_see_card(mdi, branch, tl_id, ae_id, uploader_id));

drop policy if exists dtu_handover_sel on public.dtu_handover;
create policy dtu_handover_sel on public.dtu_handover for select to authenticated
  using (public.dtu_can_see_card(mdi, branch, tl_id, null, sender_id));

drop policy if exists dtu_handover_item_sel on public.dtu_handover_item;
create policy dtu_handover_item_sel on public.dtu_handover_item for select to authenticated
  using (exists (select 1 from public.dtu_handover h where h.id = handover_id
                 and public.dtu_can_see_card(h.mdi, h.branch, h.tl_id, null, h.sender_id)));

drop policy if exists dtu_handover_log_sel on public.dtu_handover_log;
create policy dtu_handover_log_sel on public.dtu_handover_log for select to authenticated
  using (exists (select 1 from public.dtu_handover h where h.id = handover_id
                 and public.dtu_can_see_card(h.mdi, h.branch, h.tl_id, null, h.sender_id)));

drop policy if exists dtu_bast_sel on public.dtu_bast;
create policy dtu_bast_sel on public.dtu_bast for select to authenticated
  using (public.dtu_can_see_card(mdi, branch, tl_id, null, sender_id));

drop policy if exists dtu_allocation_sel on public.dtu_allocation;
create policy dtu_allocation_sel on public.dtu_allocation for select to authenticated using (
  public.dtu_is_spm() or public.dtu_is_circle()
  or tl_id = public.dtu_me() or ae_id = public.dtu_me()
);

drop policy if exists dtu_case_sel on public.dtu_case;
create policy dtu_case_sel on public.dtu_case for select to authenticated using (
  public.dtu_is_spm() or public.dtu_is_circle()
  or tl_id = public.dtu_me() or ae_id = public.dtu_me()
);

drop policy if exists dtu_event_sel on public.dtu_event;
create policy dtu_event_sel on public.dtu_event for select to authenticated
  using (exists (select 1 from public.dtu_msisdn m where m.id = msisdn_id
                 and public.dtu_can_see_card(m.mdi, m.branch, m.tl_id, m.ae_id, m.uploader_id)));

drop policy if exists dtu_ga_upload_sel on public.dtu_ga_upload;
create policy dtu_ga_upload_sel on public.dtu_ga_upload for select to authenticated
  using (public.dtu_is_spm() or public.dtu_is_circle());

drop policy if exists dtu_notification_sel on public.dtu_notification;
create policy dtu_notification_sel on public.dtu_notification for select to authenticated
  using (person_id = public.dtu_me());

drop policy if exists dtu_email_cc_sel on public.dtu_email_cc;
create policy dtu_email_cc_sel on public.dtu_email_cc for select to authenticated using (public.dtu_is_spm());

drop policy if exists dtu_email_outbox_sel on public.dtu_email_outbox;
create policy dtu_email_outbox_sel on public.dtu_email_outbox for select to authenticated using (public.dtu_is_spm());
-- dtu_push_subscription: tanpa policy (hanya lewat RPC / service role)

-- Data awal
insert into public.dtu_program (name, period)
select 'DTU Desember 2026 — SP NICE (Vanity Number)', '2026-12'
where not exists (select 1 from public.dtu_program);

insert into public.dtu_setting (key, value) values
  ('app_url', 'https://sandrahub.io'),
  ('vapid_public_key', 'BB66jW1PlF4d5vfppS2OJ7ffg3PPJGqO3yyTkNCcIAwNHqlawC1j2KzjpW0s2bOwIEFEFAsigeKuY2ImRffIkRs')
on conflict (key) do nothing;

insert into public.dtu_email_cc (kind, cc_type, value) values
  ('retur','auto','admin_circle'),
  ('bast','auto','spm'),
  ('bast','auto','admin_circle')
on conflict do nothing;
