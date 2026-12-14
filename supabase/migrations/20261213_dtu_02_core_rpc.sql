-- Infrastruktur push/notifikasi/email, penautan akun, roster, whitelist, verifikasi.
-- Secret push (webhook + VAPID private key) disimpan di Supabase Vault dengan nama
-- dtu_push_webhook_secret dan dtu_vapid_private_key — dibuat terpisah, TIDAK di file ini.
alter table public.dtu_email_outbox add column if not exists payload jsonb;
create sequence if not exists public.dtu_temp_code_seq;

-- ── Push & notifikasi ──
create or replace function public.dtu_push_secret()
returns jsonb language plpgsql stable security definer set search_path = public, vault as $$
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'webhook', (select decrypted_secret from vault.decrypted_secrets where name = 'dtu_push_webhook_secret'),
    'vapid_private', (select decrypted_secret from vault.decrypted_secrets where name = 'dtu_vapid_private_key'),
    'vapid_public', (select value from public.dtu_setting where key = 'vapid_public_key'));
end $$;
revoke all on function public.dtu_push_secret() from public, anon, authenticated;

create or replace function public.dtu_push(p_person_ids uuid[], p_kind text, p_title text, p_body text, p_url text default '/dtu')
returns void language plpgsql security definer set search_path = public, vault as $$
declare v_secret text;
begin
  if p_person_ids is null or array_length(p_person_ids,1) is null then return; end if;
  insert into public.dtu_notification(person_id, kind, title, body, url)
  select distinct unnest(p_person_ids), p_kind, p_title, p_body, p_url;
  if not exists (select 1 from public.dtu_push_subscription where person_id = any(p_person_ids)) then return; end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'dtu_push_webhook_secret';
  perform net.http_post(
    url := 'https://kqxnoovrwaxsnpdynbgi.supabase.co/functions/v1/dtu-send-push',
    headers := jsonb_build_object('Content-Type','application/json','x-dtu-secret', v_secret),
    body := jsonb_build_object('person_ids', to_jsonb(p_person_ids), 'title', p_title, 'body', p_body, 'url', p_url, 'tag', p_kind),
    timeout_milliseconds := 8000);
exception when others then
  raise warning 'dtu_push failed: %', sqlerrm;
end $$;
revoke all on function public.dtu_push(uuid[], text, text, text, text) from public, anon, authenticated;

create or replace function public.dtu_save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.dtu_me();
begin
  if v_me is null then raise exception 'Akun belum terdaftar di roster DTU'; end if;
  insert into public.dtu_push_subscription(person_id, endpoint, p256dh, auth, user_agent)
  values (v_me, p_endpoint, p_p256dh, p_auth, p_user_agent)
  on conflict (endpoint) do update set person_id = excluded.person_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end $$;

create or replace function public.dtu_delete_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.dtu_push_subscription where endpoint = p_endpoint and person_id = public.dtu_me();
$$;

create or replace function public.dtu_send_test_push()
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.dtu_me() is null then raise exception 'Akun belum terdaftar'; end if;
  perform public.dtu_push(array[public.dtu_me()], 'test', 'Notifikasi aktif', 'Anda akan menerima kabar kartu DTU di HP ini.', '/dtu');
end $$;

create or replace function public.dtu_mark_notifications_read(p_id uuid default null)
returns void language sql security definer set search_path = public as $$
  update public.dtu_notification set read_at = now()
  where person_id = public.dtu_me() and read_at is null and (p_id is null or id = p_id);
$$;

create or replace function public.dtu_email_enqueue(p_kind text, p_ref uuid, p_payload jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.dtu_email_outbox(kind, ref_id, payload) values (p_kind, p_ref, p_payload);
$$;
revoke all on function public.dtu_email_enqueue(text, uuid, jsonb) from public, anon, authenticated;

create or replace function public.dtu_log_event(p_ids uuid[], p_from text, p_to text, p_note text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.dtu_event(msisdn_id, from_status, to_status, actor, actor_label, note)
  select unnest(p_ids), p_from, p_to, auth.uid(),
         coalesce((select full_name from public.dtu_person where auth_user_id = auth.uid() limit 1),
                  (select coalesce(full_name, email) from public.profiles where id = auth.uid())), p_note;
$$;
revoke all on function public.dtu_log_event(uuid[], text, text, text) from public, anon, authenticated;

-- ── Penautan akun Google ke roster ──
create or replace function public.dtu_link_me()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_norm text := public.dtu_email_norm(auth.email()); p public.dtu_person; v_tl public.dtu_person;
begin
  if auth.uid() is null then return jsonb_build_object('status','no_auth'); end if;
  select * into p from public.dtu_person where auth_user_id = auth.uid() limit 1;
  if p.id is null then
    select * into p from public.dtu_person where email_norm = v_norm order by (status='active') desc, updated_at desc limit 1;
    if p.id is null then return jsonb_build_object('status','not_registered','email',auth.email()); end if;
    if p.auth_user_id is not null and p.auth_user_id <> auth.uid() then
      return jsonb_build_object('status','linked_other','email',auth.email());
    end if;
    update public.dtu_person set auth_user_id = auth.uid(), linked_at = now(), updated_at = now() where id = p.id returning * into p;
  end if;
  if p.status <> 'active' then return jsonb_build_object('status','inactive','email',auth.email()); end if;
  select * into v_tl from public.dtu_person where id = p.tl_id;
  return jsonb_build_object('status','ok','person', to_jsonb(p) - 'auth_user_id', 'tl', case when v_tl.id is null then null else jsonb_build_object('id',v_tl.id,'full_name',v_tl.full_name,'sales_code',v_tl.sales_code,'phone',v_tl.phone) end);
end $$;

-- ── Roster: upload SPM ── (temp table di-drop dulu: dtu_04; SM dikecualikan: dtu_09)
create or replace function public.dtu_roster_import(p_rows jsonb, p_mode text default 'upsert', p_dry_run boolean default true, p_file_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_new int := 0; v_changed int := 0; v_moved int := 0; v_inactive int := 0; v_err int := 0;
  r record; v_id uuid; v_tl uuid; v_old public.dtu_person; v_out jsonb := '[]'::jsonb; v_action text; v_errs text[];
  v_label text := (select coalesce(full_name,email) from public.profiles where id = auth.uid());
begin
  if not public.dtu_is_spm() then raise exception 'Hanya SPM yang bisa upload roster'; end if;
  if p_mode not in ('upsert','replace') then raise exception 'mode tidak dikenal'; end if;

  create temp table _r on commit drop as
  select row_number() over () as rn,
         nullif(btrim(x.sales_code),'') sales_code, nullif(btrim(x.full_name),'') full_name,
         nullif(btrim(x.tl_name),'') tl_name, nullif(btrim(x.sm),'') sm, nullif(btrim(x.rh),'') rh,
         coalesce(nullif(btrim(x.status),''),'Active') status, nullif(btrim(x.city),'') city,
         case when upper(coalesce(x.ket,'')) like 'TL%' then 'tl' else 'ae' end as role,
         nullif(btrim(x.email),'') email, nullif(regexp_replace(coalesce(x.phone,''),'\D','','g'),'') phone,
         nullif(btrim(x.agency),'') agency
  from jsonb_to_recordset(p_rows) as x(sales_code text, full_name text, tl_name text, sm text, rh text, status text, city text, ket text, email text, phone text, agency text);

  for r in select * from _r order by (role='tl') desc, rn loop
    v_errs := array[]::text[];
    if r.sales_code is null then v_errs := v_errs || 'Sales Code kosong'; end if;
    if r.full_name is null then v_errs := v_errs || 'Nama kosong'; end if;
    if r.email is null then v_errs := v_errs || 'Email kosong'; end if;
    if (select count(*) from _r where sales_code = r.sales_code) > 1 then v_errs := v_errs || 'Sales Code ganda di file'; end if;
    v_tl := null;
    if r.role = 'ae' then
      select p.id into v_tl from public.dtu_person p
       where p.role = 'tl' and upper(btrim(p.full_name)) = upper(btrim(r.tl_name))
         and p.sales_code in (select sales_code from _r where role='tl')
       limit 1;
      if v_tl is null and not p_dry_run then
        select p.id into v_tl from public.dtu_person p where p.role='tl' and p.status='active' and upper(btrim(p.full_name)) = upper(btrim(r.tl_name)) limit 1;
      end if;
      if v_tl is null and not exists (select 1 from _r t where t.role='tl' and upper(t.full_name) = upper(r.tl_name)) then
        v_errs := v_errs || ('TL "' || coalesce(r.tl_name,'-') || '" tidak ditemukan');
      end if;
    end if;

    select * into v_old from public.dtu_person where sales_code = r.sales_code;
    if array_length(v_errs,1) > 0 then
      v_action := 'error'; v_err := v_err + 1;
    elsif v_old.id is null then
      v_action := 'new'; v_new := v_new + 1;
    elsif v_old.role = 'ae' and r.role = 'ae' and (select upper(full_name) from public.dtu_person where id = v_old.tl_id) is distinct from upper(r.tl_name) then
      v_action := 'moved'; v_moved := v_moved + 1;
    elsif (v_old.full_name, coalesce(v_old.email,''), coalesce(v_old.phone,''), coalesce(v_old.city,''), coalesce(v_old.sm,''), coalesce(v_old.rh,''), coalesce(v_old.agency,''), v_old.role, v_old.status)
          is distinct from (r.full_name, coalesce(r.email,''), coalesce(r.phone,''), coalesce(r.city,''), coalesce(r.sm,''), coalesce(r.rh,''), coalesce(r.agency,''), r.role, case when upper(r.status)='ACTIVE' then 'active' else 'inactive' end) then
      v_action := 'changed'; v_changed := v_changed + 1;
    else v_action := 'same'; end if;

    if p_dry_run then
      if v_action <> 'same' then
        v_out := v_out || jsonb_build_object('rn', r.rn, 'sales_code', r.sales_code, 'full_name', r.full_name, 'role', r.role, 'tl_name', r.tl_name, 'city', r.city, 'action', v_action, 'errors', to_jsonb(v_errs));
      end if;
      continue;
    end if;
    if v_action in ('error','same') then continue; end if;

    if r.role = 'ae' and v_tl is null then
      select id into v_tl from public.dtu_person where role='tl' and upper(full_name) = upper(r.tl_name) order by (status='active') desc limit 1;
    end if;

    if v_old.id is null then
      insert into public.dtu_person(sales_code, full_name, role, tl_id, sm, rh, city, email, email_norm, phone, agency, status, source, created_by)
      values (r.sales_code, r.full_name, r.role, v_tl, r.sm, r.rh, r.city, r.email, public.dtu_email_norm(r.email), r.phone, r.agency,
              case when upper(r.status)='ACTIVE' then 'active' else 'inactive' end, 'upload', auth.uid());
    else
      insert into public.dtu_person_history(person_id, field, old_value, new_value, changed_by, changed_by_label, source)
      select v_old.id, f, o, n, auth.uid(), v_label, 'upload' from (values
        ('full_name', v_old.full_name, r.full_name), ('email', v_old.email, r.email), ('phone', v_old.phone, r.phone),
        ('city', v_old.city, r.city), ('sm', v_old.sm, r.sm), ('rh', v_old.rh, r.rh), ('agency', v_old.agency, r.agency),
        ('tl', (select full_name from public.dtu_person where id = v_old.tl_id), case when r.role='ae' then r.tl_name end),
        ('status', v_old.status, case when upper(r.status)='ACTIVE' then 'active' else 'inactive' end)) t(f,o,n)
      where o is distinct from n;
      update public.dtu_person set full_name = r.full_name, role = r.role, tl_id = case when r.role='ae' then v_tl else null end,
        sm = r.sm, rh = r.rh, city = r.city,
        email = r.email, email_norm = public.dtu_email_norm(r.email),
        auth_user_id = case when public.dtu_email_norm(r.email) is distinct from v_old.email_norm then null else auth_user_id end,
        phone = r.phone, agency = r.agency,
        status = case when upper(r.status)='ACTIVE' then 'active' else 'inactive' end, updated_at = now()
      where id = v_old.id;
    end if;
  end loop;

  if p_mode = 'replace' then
    if p_dry_run then
      select count(*) into v_inactive from public.dtu_person p where p.source='upload' and p.status='active' and p.sales_code not in (select sales_code from _r where sales_code is not null);
    else
      with x as (update public.dtu_person p set status='inactive', updated_at=now()
                 where p.source='upload' and p.status='active' and p.sales_code not in (select sales_code from _r where sales_code is not null)
                 returning p.id)
      select count(*) into v_inactive from x;
    end if;
  end if;

  if not p_dry_run then
    insert into public.dtu_roster_upload(file_name, mode, n_new, n_changed, n_moved, n_inactive, n_error, uploaded_by)
    values (p_file_name, p_mode, v_new, v_changed, v_moved, v_inactive, v_err, auth.uid());
  end if;
  return jsonb_build_object('new', v_new, 'changed', v_changed, 'moved', v_moved, 'inactive', v_inactive, 'error', v_err,
                            'total', (select count(*) from _r), 'rows', v_out);
end $$;

-- ── Roster: TL kelola AE ──
create or replace function public.dtu_tl_upsert_ae(p_id uuid, p_full_name text, p_email text, p_phone text, p_sales_code text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_me public.dtu_person; v_ae public.dtu_person; v_norm text := public.dtu_email_norm(p_email); v_other public.dtu_person; v_code text;
begin
  select * into v_me from public.dtu_person where id = public.dtu_me();
  if v_me.id is null or v_me.role <> 'tl' then raise exception 'Hanya TL'; end if;
  if coalesce(btrim(p_full_name),'') = '' then raise exception 'Nama wajib diisi'; end if;
  v_code := nullif(upper(btrim(p_sales_code)),'');
  if p_id is null then
    if v_norm is null then raise exception 'Email wajib diisi'; end if;
    select * into v_other from public.dtu_person where email_norm = v_norm and status = 'active' limit 1;
    if v_other.id is not null then
      if v_other.tl_id = v_me.id then raise exception 'AE dengan email ini sudah ada di tim Anda'; end if;
      raise exception 'Email ini terdaftar di tim TL lain. Pemindahan antar TL dilakukan SPM.';
    end if;
    if v_code is not null and exists (select 1 from public.dtu_person where sales_code = v_code) then raise exception 'Sales Code sudah dipakai'; end if;
    insert into public.dtu_person(sales_code, full_name, role, tl_id, sm, rh, city, email, email_norm, phone, agency, source, created_by)
    values (coalesce(v_code, 'DTU-' || lpad(nextval('public.dtu_temp_code_seq')::text, 4, '0')), btrim(p_full_name), 'ae', v_me.id, v_me.sm, v_me.rh, v_me.city,
            btrim(p_email), v_norm, nullif(regexp_replace(coalesce(p_phone,''),'\D','','g'),''), v_me.agency, 'tl', auth.uid())
    returning * into v_ae;
    insert into public.dtu_person_history(person_id, field, old_value, new_value, changed_by, changed_by_label, source)
    values (v_ae.id, 'created', null, v_ae.full_name, auth.uid(), v_me.full_name, 'tl');
    return v_ae.id;
  end if;
  select * into v_ae from public.dtu_person where id = p_id;
  if v_ae.id is null or v_ae.tl_id <> v_me.id then raise exception 'AE bukan anggota tim Anda'; end if;
  if v_norm is distinct from v_ae.email_norm then
    if v_ae.auth_user_id is not null then raise exception 'Email tidak bisa diubah karena AE sudah pernah login'; end if;
    if exists (select 1 from public.dtu_person where email_norm = v_norm and id <> v_ae.id and status='active') then raise exception 'Email sudah dipakai orang lain'; end if;
  end if;
  if v_code is not null and v_code <> v_ae.sales_code and exists (select 1 from public.dtu_person where sales_code = v_code) then raise exception 'Sales Code sudah dipakai'; end if;
  insert into public.dtu_person_history(person_id, field, old_value, new_value, changed_by, changed_by_label, source)
  select v_ae.id, f, o, n, auth.uid(), v_me.full_name, 'tl' from (values
    ('full_name', v_ae.full_name, btrim(p_full_name)), ('email', v_ae.email, btrim(p_email)),
    ('phone', v_ae.phone, nullif(regexp_replace(coalesce(p_phone,''),'\D','','g'),'')), ('sales_code', v_ae.sales_code, coalesce(v_code, v_ae.sales_code))) t(f,o,n)
  where o is distinct from n;
  update public.dtu_person set full_name = btrim(p_full_name), email = btrim(p_email), email_norm = v_norm,
    phone = nullif(regexp_replace(coalesce(p_phone,''),'\D','','g'),''), sales_code = coalesce(v_code, sales_code), updated_at = now()
  where id = v_ae.id;
  return v_ae.id;
end $$;

create or replace function public.dtu_tl_set_ae_status(p_id uuid, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_ae public.dtu_person;
begin
  select * into v_ae from public.dtu_person where id = p_id;
  if v_ae.id is null or v_ae.tl_id is distinct from public.dtu_me() then raise exception 'AE bukan anggota tim Anda'; end if;
  if not p_active and exists (select 1 from public.dtu_msisdn where ae_id = p_id and status = 'di_ae') then
    raise exception 'AE masih memegang kartu. Tarik atau pindahkan kartunya dulu.';
  end if;
  if not p_active and exists (select 1 from public.dtu_allocation where ae_id = p_id and status = 'open') then
    raise exception 'AE masih punya alokasi terbuka. Batalkan alokasinya dulu.';
  end if;
  update public.dtu_person set status = case when p_active then 'active' else 'inactive' end, updated_at = now() where id = p_id;
  insert into public.dtu_person_history(person_id, field, old_value, new_value, changed_by, changed_by_label, source)
  values (p_id, 'status', v_ae.status, case when p_active then 'active' else 'inactive' end, auth.uid(),
          (select full_name from public.dtu_person where id = public.dtu_me()), 'tl');
end $$;

-- ── Whitelist ──
create or replace function public.dtu_upload_targets()
returns jsonb language sql stable security definer set search_path = public as $$
  with b as (
    select distinct upper(btrim(branch)) branch from public.mf_dse_database where mdi is not null and coalesce(is_revoked,false)=false
  ), t as (select branch, public.dtu_branch_mdi(branch) mdi from b)
  select coalesce(jsonb_agg(jsonb_build_object('branch', branch, 'mdi', mdi) order by mdi, branch), '[]'::jsonb) from t
  where public.dtu_is_spm()
     or mdi = any(public.dtu_my_mdis())
     or branch = any(public.dtu_my_branches());
$$;

create or replace function public.dtu_whitelist_check(p_program uuid, p_msisdns text[])
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('existing', coalesce(jsonb_agg(m.msisdn), '[]'::jsonb))
  from public.dtu_msisdn m where m.program_id = p_program and m.msisdn = any(p_msisdns) and public.dtu_is_dashboard_user();
$$;

create or replace function public.dtu_whitelist_commit(p_program uuid, p_branch text, p_tl uuid, p_file_name text, p_msisdns text[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_mdi text := public.dtu_branch_mdi(p_branch); v_role text; v_batch uuid; v_rej jsonb := '[]'::jsonb; v_ids uuid[]; s text; v_seen text[] := array[]::text[];
  v_prof record;
begin
  if v_mdi is null then raise exception 'Branch tidak dikenal'; end if;
  if public.dtu_is_spm() then v_role := 'spm_sumatera';
  elsif v_mdi = any(public.dtu_my_mdis()) then v_role := 'admin_partner';
  elsif upper(btrim(p_branch)) = any(public.dtu_my_branches()) then v_role := 'admin_area';
  else raise exception 'Anda tidak berhak upload untuk branch ini'; end if;
  if not exists (select 1 from public.dtu_person where id = p_tl and role = 'tl' and status = 'active') then raise exception 'TL tidak aktif atau tidak ditemukan'; end if;
  if not exists (select 1 from public.dtu_program where id = p_program and status = 'active') then raise exception 'Program tidak aktif'; end if;
  select full_name, email into v_prof from public.profiles where id = auth.uid();
  insert into public.dtu_whitelist_batch(program_id, mdi, branch, tl_id, uploaded_by, uploaded_by_role, uploaded_by_name, uploaded_by_email, file_name, n_rows)
  values (p_program, v_mdi, upper(btrim(p_branch)), p_tl, auth.uid(), v_role, v_prof.full_name, coalesce(v_prof.email, auth.email()), p_file_name, coalesce(array_length(p_msisdns,1),0))
  returning id into v_batch;
  foreach s in array coalesce(p_msisdns, array[]::text[]) loop
    s := btrim(s);
    if s !~ '^628[0-9]{8,12}$' then v_rej := v_rej || jsonb_build_object('msisdn', s, 'reason', 'Format harus 628xxxxxxxx (11-15 digit)'); continue; end if;
    if s = any(v_seen) then v_rej := v_rej || jsonb_build_object('msisdn', s, 'reason', 'Ganda di file'); continue; end if;
    v_seen := v_seen || s;
    if exists (select 1 from public.dtu_msisdn where program_id = p_program and msisdn = s) then
      v_rej := v_rej || jsonb_build_object('msisdn', s, 'reason', 'Sudah ada di program'); continue; end if;
  end loop;
  with ins as (
    insert into public.dtu_msisdn(program_id, msisdn, batch_id, mdi, branch, uploader_id, tl_id)
    select p_program, x, v_batch, v_mdi, upper(btrim(p_branch)), auth.uid(), p_tl from unnest(v_seen) x
    where not exists (select 1 from public.dtu_msisdn m where m.program_id = p_program and m.msisdn = x)
    returning id)
  select array_agg(id) into v_ids from ins;
  update public.dtu_whitelist_batch set n_rows = coalesce(array_length(v_ids,1),0) where id = v_batch;
  perform public.dtu_log_event(v_ids, null, 'uploaded', 'Upload whitelist');
  return jsonb_build_object('batch_id', v_batch, 'inserted', coalesce(array_length(v_ids,1),0), 'rejected', v_rej, 'mdi', v_mdi);
end $$;

-- ── Verifikasi Admin Circle ──
create or replace function public.dtu_verify(p_ids uuid[], p_decision text, p_reason text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_ok uuid[]; v_ga uuid[]; v_ret uuid[]; r record;
begin
  if not public.dtu_is_circle() then raise exception 'Hanya Admin Circle yang bisa memverifikasi'; end if;
  if p_decision not in ('verified','retur') then raise exception 'Keputusan tidak dikenal'; end if;
  if p_decision = 'retur' and coalesce(btrim(p_reason),'') = '' then raise exception 'Alasan retur wajib'; end if;
  if p_decision = 'verified' then
    select array_agg(id) filter (where ga_date is null and coalesce(usage,0) = 0), array_agg(id) filter (where ga_date is not null or coalesce(usage,0) > 0)
      into v_ok, v_ga from public.dtu_msisdn where id = any(p_ids) and status = 'uploaded';
    update public.dtu_msisdn set status='verified', verified_by=auth.uid(), verified_at=now(), updated_at=now() where id = any(v_ok);
    perform public.dtu_log_event(v_ok, 'uploaded', 'verified', null);
    update public.dtu_msisdn set status='retur', retur_reason='Sudah GA', retur_at=now(), ga_before_delivery=true, verified_by=auth.uid(), verified_at=now(), updated_at=now() where id = any(v_ga);
    perform public.dtu_log_event(v_ga, 'uploaded', 'retur', 'Sudah GA');
    v_ret := v_ga;
    for r in select tl_id, count(*) n from public.dtu_msisdn where id = any(v_ok) group by tl_id loop
      perform public.dtu_push(array[r.tl_id], 'verified', 'Kartu siap diambil', r.n || ' kartu SP NICE lolos verifikasi dan siap diambil di MDI.', '/dtu?tab=ambil');
    end loop;
  else
    select array_agg(id) into v_ret from public.dtu_msisdn where id = any(p_ids) and status = 'uploaded';
    update public.dtu_msisdn set status='retur', retur_reason=p_reason, retur_note=p_note, retur_at=now(), verified_by=auth.uid(), verified_at=now(), updated_at=now() where id = any(v_ret);
    perform public.dtu_log_event(v_ret, 'uploaded', 'retur', p_reason);
  end if;
  for r in select uploader_id, array_agg(id) ids from public.dtu_msisdn where id = any(v_ret) group by uploader_id loop
    perform public.dtu_email_enqueue('retur', r.uploader_id, jsonb_build_object('msisdn_ids', to_jsonb(r.ids)));
  end loop;
  return jsonb_build_object('verified', coalesce(array_length(v_ok,1),0), 'retur', coalesce(array_length(v_ret,1),0), 'ga', coalesce(array_length(v_ga,1),0));
end $$;

create or replace function public.dtu_replace_msisdn(p_old uuid, p_new text)
returns uuid language plpgsql security definer set search_path = public as $$
declare o public.dtu_msisdn; v_id uuid; s text := btrim(p_new);
begin
  select * into o from public.dtu_msisdn where id = p_old;
  if o.id is null or not (public.dtu_is_spm() or o.uploader_id = auth.uid() or upper(o.mdi) = any(public.dtu_my_mdis()) or upper(o.branch) = any(public.dtu_my_branches())) then
    raise exception 'Tidak berhak'; end if;
  if o.status <> 'retur' or o.replaced_by_id is not null then raise exception 'Kartu ini tidak bisa diganti'; end if;
  if s !~ '^628[0-9]{8,12}$' then raise exception 'Format MSISDN harus 628xxxxxxxx'; end if;
  if exists (select 1 from public.dtu_msisdn where program_id = o.program_id and msisdn = s) then raise exception 'MSISDN sudah ada di program'; end if;
  insert into public.dtu_msisdn(program_id, msisdn, batch_id, mdi, branch, uploader_id, tl_id, replaces_id)
  values (o.program_id, s, o.batch_id, o.mdi, o.branch, o.uploader_id, o.tl_id, o.id) returning id into v_id;
  update public.dtu_msisdn set replaced_by_id = v_id, updated_at = now() where id = o.id;
  perform public.dtu_log_event(array[v_id], null, 'uploaded', 'Pengganti ' || o.msisdn);
  return v_id;
end $$;
