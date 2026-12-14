-- DTU 17: SPM menambah / mengubah TL & AE secara manual (dari User Management atau tab Roster DTU)
create or replace function public.dtu_spm_upsert_person(
  p_id uuid, p_role text, p_sales_code text, p_full_name text, p_tl_id uuid default null,
  p_sm text default null, p_rh text default null, p_city text default null, p_email text default null,
  p_phone text default null, p_agency text default null, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_old public.dtu_person; v_new public.dtu_person; v_tl public.dtu_person; v_norm text := public.dtu_email_norm(p_email);
        v_code text := nullif(upper(btrim(p_sales_code)),''); v_phone text := nullif(regexp_replace(coalesce(p_phone,''),'\D','','g'),'');
        v_label text; v_held int;
begin
  if not public.dtu_is_spm() then raise exception 'Hanya SPM yang bisa mengubah mapping'; end if;
  if p_role not in ('tl','ae') then raise exception 'Peran harus TL atau AE'; end if;
  if coalesce(btrim(p_full_name),'') = '' then raise exception 'Nama wajib diisi'; end if;
  if v_code is null then raise exception 'Sales Code wajib diisi'; end if;
  if v_norm is null then raise exception 'Gmail wajib diisi (dipakai untuk login)'; end if;
  if p_role = 'ae' then
    select * into v_tl from public.dtu_person where id = p_tl_id and role = 'tl';
    if v_tl.id is null then raise exception 'Pilih TL untuk AE ini'; end if;
  end if;
  v_label := coalesce((select coalesce(full_name, email) from public.profiles where id = auth.uid()), 'SPM');
  if exists (select 1 from public.dtu_person where sales_code = v_code and id is distinct from p_id) then raise exception 'Sales Code % sudah dipakai', v_code; end if;
  if exists (select 1 from public.dtu_person where email_norm = v_norm and status = 'active' and id is distinct from p_id) then raise exception 'Gmail ini sudah dipakai akun aktif lain'; end if;

  if p_id is null then
    insert into public.dtu_person(sales_code, full_name, role, tl_id, sm, rh, city, email, email_norm, phone, agency, status, source, created_by)
    values (v_code, btrim(p_full_name), p_role, case when p_role = 'ae' then v_tl.id end,
            coalesce(nullif(btrim(p_sm),''), v_tl.sm), coalesce(nullif(btrim(p_rh),''), v_tl.rh), coalesce(nullif(btrim(p_city),''), v_tl.city),
            btrim(p_email), v_norm, v_phone, coalesce(nullif(btrim(p_agency),''), v_tl.agency),
            case when p_active then 'active' else 'inactive' end, 'upload', auth.uid())
    returning * into v_new;
    insert into public.dtu_person_history(person_id, field, old_value, new_value, changed_by, changed_by_label, source, person_label)
    values (v_new.id, 'created', null, v_new.full_name, auth.uid(), v_label, 'spm', v_new.full_name);
    return v_new.id;
  end if;

  select * into v_old from public.dtu_person where id = p_id;
  if v_old.id is null or v_old.role not in ('tl','ae') then raise exception 'Akun tidak ditemukan'; end if;
  if v_old.role <> p_role then raise exception 'Peran tidak bisa diganti. Hapus akun lalu daftarkan ulang.'; end if;
  -- AE yang masih memegang kartu tidak boleh pindah TL atau dinonaktifkan sebelum kartunya dimutasi
  if p_role = 'ae' and (v_old.tl_id is distinct from v_tl.id or not p_active) then
    select count(*) into v_held from public.dtu_msisdn where ae_id = v_old.id and status = 'di_ae';
    if v_held > 0 then raise exception 'AE masih memegang % kartu. Tarik kartunya lewat Mutasi dulu, baru pindah TL / nonaktifkan.', v_held; end if;
  end if;
  if p_role = 'tl' and not p_active and exists (select 1 from public.dtu_person where tl_id = v_old.id and status = 'active') then
    raise exception 'TL masih punya AE aktif. Pindahkan AE-nya dulu.'; end if;

  insert into public.dtu_person_history(person_id, field, old_value, new_value, changed_by, changed_by_label, source, person_label)
  select v_old.id, f, o, n, auth.uid(), v_label, 'spm', btrim(p_full_name) from (values
    ('sales_code', v_old.sales_code, v_code), ('full_name', v_old.full_name, btrim(p_full_name)),
    ('tl', (select full_name from public.dtu_person where id = v_old.tl_id), v_tl.full_name),
    ('sm', v_old.sm, nullif(btrim(p_sm),'')), ('rh', v_old.rh, nullif(btrim(p_rh),'')), ('city', v_old.city, nullif(btrim(p_city),'')),
    ('email', v_old.email, btrim(p_email)), ('phone', v_old.phone, v_phone), ('agency', v_old.agency, nullif(btrim(p_agency),'')),
    ('status', v_old.status, case when p_active then 'active' else 'inactive' end)) t(f,o,n)
  where o is distinct from n;
  update public.dtu_person set sales_code = v_code, full_name = btrim(p_full_name),
    tl_id = case when p_role = 'ae' then v_tl.id else null end,
    sm = case when p_role = 'ae' then coalesce(nullif(btrim(p_sm),''), v_tl.sm) else nullif(btrim(p_sm),'') end,
    rh = case when p_role = 'ae' then coalesce(nullif(btrim(p_rh),''), v_tl.rh) else nullif(btrim(p_rh),'') end,
    city = nullif(btrim(p_city),''),
    email = btrim(p_email), email_norm = v_norm, phone = v_phone, agency = nullif(btrim(p_agency),''),
    status = case when p_active then 'active' else 'inactive' end,
    auth_user_id = case when v_norm is distinct from v_old.email_norm then null else auth_user_id end,
    linked_at = case when v_norm is distinct from v_old.email_norm then null else linked_at end
  where id = v_old.id;
  -- AE milik TL ini ikut SM/RH baru
  if p_role = 'tl' then update public.dtu_person set sm = nullif(btrim(p_sm),''), rh = nullif(btrim(p_rh),'') where tl_id = v_old.id and sm is distinct from nullif(btrim(p_sm),''); end if;
  return v_old.id;
end $$;
revoke all on function public.dtu_spm_upsert_person(uuid,text,text,text,uuid,text,text,text,text,text,text,boolean) from public, anon;
grant execute on function public.dtu_spm_upsert_person(uuid,text,text,text,uuid,text,text,text,text,text,text,boolean) to authenticated;
