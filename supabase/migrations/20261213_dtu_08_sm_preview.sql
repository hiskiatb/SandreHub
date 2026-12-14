-- Akses Sales Manager (SM) + mode pratinjau SPM + overview TL per parameter
alter table public.dtu_person drop constraint if exists dtu_person_role_check;
alter table public.dtu_person add constraint dtu_person_role_check check (role in ('tl','ae','sm'));
create sequence if not exists public.dtu_sm_code_seq;

create or replace function public.dtu_my_sm_name()
returns text language sql stable security definer set search_path = public as $$
  select upper(btrim(full_name)) from public.dtu_person where auth_user_id = auth.uid() and status = 'active' and role = 'sm' limit 1;
$$;

-- SM boleh melihat TL dengan kolom SM = namanya, beserta AE & kartu mereka
create or replace function public.dtu_sm_has_tl(p_tl uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.dtu_my_sm_name() is not null and exists (select 1 from public.dtu_person t where t.id = p_tl and upper(btrim(t.sm)) = public.dtu_my_sm_name());
$$;

create or replace function public.dtu_can_see_card(p_mdi text, p_branch text, p_tl uuid, p_ae uuid, p_uploader uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.dtu_is_spm() or public.dtu_is_circle()
      or p_uploader = auth.uid()
      or upper(p_mdi) = any(public.dtu_my_mdis())
      or upper(p_branch) = any(public.dtu_my_branches())
      or (public.dtu_me() is not null and (p_tl = public.dtu_me() or p_ae = public.dtu_me()))
      or public.dtu_sm_has_tl(p_tl);
$$;

drop policy if exists dtu_person_sel on public.dtu_person;
create policy dtu_person_sel on public.dtu_person for select to authenticated using (
  public.dtu_is_spm() or public.dtu_is_circle()
  or ((public.dtu_has('admin_partner') or public.dtu_has('admin_area')) and role = 'tl' and status = 'active')
  or auth_user_id = auth.uid()
  or (public.dtu_me() is not null and (tl_id = public.dtu_me() or id = public.dtu_my_tl()))
  or (public.dtu_my_sm_name() is not null and role in ('tl','ae') and upper(btrim(sm)) = public.dtu_my_sm_name())
  or ((public.dtu_has('admin_partner') or public.dtu_has('admin_area')) and exists (
        select 1 from public.dtu_msisdn m where (m.ae_id = dtu_person.id or m.tl_id = dtu_person.id)
          and (m.uploader_id = auth.uid() or upper(m.mdi) = any(public.dtu_my_mdis()) or upper(m.branch) = any(public.dtu_my_branches()))))
);
drop policy if exists dtu_allocation_sel on public.dtu_allocation;
create policy dtu_allocation_sel on public.dtu_allocation for select to authenticated using (
  public.dtu_is_spm() or public.dtu_is_circle() or tl_id = public.dtu_me() or ae_id = public.dtu_me() or public.dtu_sm_has_tl(tl_id));
drop policy if exists dtu_case_sel on public.dtu_case;
create policy dtu_case_sel on public.dtu_case for select to authenticated using (
  public.dtu_is_spm() or public.dtu_is_circle() or tl_id = public.dtu_me() or ae_id = public.dtu_me() or public.dtu_sm_has_tl(tl_id));

-- SPM kelola akun SM
create or replace function public.dtu_spm_upsert_sm(p_id uuid, p_full_name text, p_email text, p_phone text, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_norm text := public.dtu_email_norm(p_email); v_old public.dtu_person;
begin
  if not public.dtu_is_spm() then raise exception 'Hanya SPM'; end if;
  if coalesce(btrim(p_full_name),'') = '' then raise exception 'Nama SM wajib diisi'; end if;
  if v_norm is null then raise exception 'Email wajib diisi'; end if;
  if exists (select 1 from public.dtu_person where email_norm = v_norm and status = 'active' and id is distinct from p_id) then raise exception 'Email sudah dipakai orang lain di roster'; end if;
  if p_id is null then
    insert into public.dtu_person(sales_code, full_name, role, email, email_norm, phone, source, created_by, status)
    values ('SM-' || lpad(nextval('public.dtu_sm_code_seq')::text, 3, '0'), btrim(p_full_name), 'sm', btrim(p_email), v_norm, nullif(regexp_replace(coalesce(p_phone,''),'\D','','g'),''), 'upload', auth.uid(),
            case when p_active then 'active' else 'inactive' end)
    returning id into v_id;
  else
    select * into v_old from public.dtu_person where id = p_id and role = 'sm';
    if v_old.id is null then raise exception 'SM tidak ditemukan'; end if;
    update public.dtu_person set full_name = btrim(p_full_name), email = btrim(p_email), email_norm = v_norm,
      auth_user_id = case when v_norm is distinct from v_old.email_norm then null else auth_user_id end,
      phone = nullif(regexp_replace(coalesce(p_phone,''),'\D','','g'),''), status = case when p_active then 'active' else 'inactive' end, updated_at = now()
    where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

-- Pratinjau SPM: identitas orang yang dipratinjau (hanya lihat)
create or replace function public.dtu_preview_person(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.dtu_person; v_tl public.dtu_person;
begin
  if not public.dtu_is_spm() then raise exception 'Mode pratinjau hanya untuk SPM'; end if;
  select * into p from public.dtu_person where id = p_id;
  if p.id is null then raise exception 'Orang tidak ditemukan di roster'; end if;
  select * into v_tl from public.dtu_person where id = p.tl_id;
  return jsonb_build_object('status','ok','preview',true,'person', to_jsonb(p) - 'auth_user_id',
    'tl', case when v_tl.id is null then null else jsonb_build_object('id',v_tl.id,'full_name',v_tl.full_name,'sales_code',v_tl.sales_code,'phone',v_tl.phone) end);
end $$;

-- Ringkasan TL: diri sendiri, atau TL lain oleh SPM / SM-nya
drop function if exists public.dtu_tl_overview();
create or replace function public.dtu_tl_overview(p_tl uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_id uuid := coalesce(p_tl, public.dtu_me());
begin
  if v_id is null then return null; end if;
  if p_tl is not null and p_tl is distinct from public.dtu_me() and not (public.dtu_is_spm() or public.dtu_sm_has_tl(p_tl)) then raise exception 'Tidak berhak'; end if;
  return (
  with ready as (
    select m.uploader_id sender_id, m.mdi, m.branch,
           count(*) filter (where m.status='verified' and m.handover_id is null and m.ga_date is null and coalesce(m.usage,0)=0) ready,
           count(*) filter (where m.status='uploaded') waiting
    from public.dtu_msisdn m where m.tl_id = v_id and m.status in ('verified','uploaded') group by 1,2,3),
  ho as (select h.* from public.dtu_handover h where h.tl_id = v_id and h.status in ('awaiting_tl','awaiting_sender','awaiting_tl_ack'))
  select jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object('sender_id', r.sender_id, 'mdi', r.mdi, 'branch', r.branch, 'ready', r.ready, 'waiting', r.waiting,
        'sender_name', (select coalesce(full_name, email) from public.profiles where id = r.sender_id)) order by r.mdi, r.branch) from ready r), '[]'::jsonb),
    'handovers', coalesce((select jsonb_agg(to_jsonb(h) || jsonb_build_object(
        'handed', (select count(*) from public.dtu_handover_item i where i.handover_id = h.id and i.handed),
        'sender_name', (select coalesce(full_name, email) from public.profiles where id = h.sender_id)) order by h.created_at desc) from ho h), '[]'::jsonb),
    'stock', (select count(*) from public.dtu_msisdn m where m.tl_id = v_id and m.status='bast' and m.ae_id is null),
    'open_alloc', (select coalesce(sum(a.qty - (select count(*) from public.dtu_msisdn x where x.allocation_id = a.id)),0) from public.dtu_allocation a where a.tl_id = v_id and a.status='open')
  ));
end $$;

-- Statistik untuk SM (atau SPM yang mempratinjau SM): per TL & AE
create or replace function public.dtu_sm_stats(p_sm uuid default null)
returns table(tl_id uuid, tl_name text, tl_code text, tl_city text, ae_id uuid, ae_name text, status text, n bigint)
language plpgsql stable security definer set search_path = public as $$
declare v_name text;
begin
  if p_sm is null then v_name := public.dtu_my_sm_name();
  else
    if not public.dtu_is_spm() and p_sm is distinct from public.dtu_me() then raise exception 'Tidak berhak'; end if;
    select upper(btrim(full_name)) into v_name from public.dtu_person where id = p_sm and role = 'sm';
  end if;
  if v_name is null then raise exception 'Akun SM tidak ditemukan'; end if;
  return query
    select t.id, t.full_name, t.sales_code, t.city, m.ae_id, a.full_name, m.status, count(m.id)
    from public.dtu_person t
    left join public.dtu_msisdn m on m.tl_id = t.id
    left join public.dtu_person a on a.id = m.ae_id
    where t.role = 'tl' and t.status = 'active' and upper(btrim(t.sm)) = v_name
    group by 1,2,3,4,5,6,7;
end $$;

create or replace function public.dtu_sm_team(p_sm uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_name text;
begin
  if p_sm is null then v_name := public.dtu_my_sm_name();
  else
    if not public.dtu_is_spm() and p_sm is distinct from public.dtu_me() then raise exception 'Tidak berhak'; end if;
    select upper(btrim(full_name)) into v_name from public.dtu_person where id = p_sm and role = 'sm';
  end if;
  if v_name is null then raise exception 'Akun SM tidak ditemukan'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'full_name', t.full_name, 'sales_code', t.sales_code, 'city', t.city, 'phone', t.phone,
      'linked', t.linked_at is not null,
      'ae_total', (select count(*) from public.dtu_person a where a.tl_id = t.id and a.status = 'active'),
      'ae_linked', (select count(*) from public.dtu_person a where a.tl_id = t.id and a.status = 'active' and a.linked_at is not null),
      'open_cases', (select count(*) from public.dtu_case c where c.tl_id = t.id and c.status = 'open'),
      'pending_handover', (select count(*) from public.dtu_handover h where h.tl_id = t.id and h.status in ('awaiting_tl','awaiting_sender','awaiting_tl_ack'))
    ) order by t.city, t.full_name), '[]'::jsonb)
    from public.dtu_person t where t.role = 'tl' and t.status = 'active' and upper(btrim(t.sm)) = v_name);
end $$;
