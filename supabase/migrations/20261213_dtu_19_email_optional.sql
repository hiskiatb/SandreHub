-- DTU 19: Email boleh menyusul. Kartu bisa dipindah ke orang yang belum punya email/login;
-- begitu emailnya diisi dan ia login, semua kartu & riwayatnya langsung terlihat.
do $$ declare d text; begin
  -- 1. SPM tambah/ubah TL & AE: Gmail opsional
  d := pg_get_functiondef('public.dtu_spm_upsert_person(uuid,text,text,text,uuid,text,text,text,text,text,text,boolean)'::regprocedure);
  d := replace(d, '  if v_norm is null then raise exception ''Gmail wajib diisi (dipakai untuk login)''; end if;' || chr(10), '');
  d := replace(d, 'btrim(p_email), v_norm, v_phone', 'nullif(btrim(p_email),''''), v_norm, v_phone');
  d := replace(d, '(''email'', v_old.email, btrim(p_email))', '(''email'', v_old.email, nullif(btrim(p_email),''''))');
  d := replace(d, 'email = btrim(p_email), email_norm = v_norm', 'email = nullif(btrim(p_email),''''), email_norm = v_norm');
  if position('Gmail wajib' in d) > 0 or position('nullif(btrim(p_email),''''), v_norm, v_phone' in d) = 0 then raise exception 'patch 1 gagal'; end if;
  execute d;

  -- 2. Akun SM: email opsional
  d := pg_get_functiondef('public.dtu_spm_upsert_sm(uuid,text,text,text,boolean)'::regprocedure);
  d := replace(d, '  if v_norm is null then raise exception ''Email wajib diisi''; end if;' || chr(10), '');
  d := replace(d, '''sm'', btrim(p_email), v_norm', '''sm'', nullif(btrim(p_email),''''), v_norm');
  d := replace(d, 'email = btrim(p_email), email_norm = v_norm', 'email = nullif(btrim(p_email),''''), email_norm = v_norm');
  if position('Email wajib' in d) > 0 then raise exception 'patch 2 gagal'; end if;
  execute d;

  -- 3. TL tambah AE dari HP: Gmail boleh menyusul
  d := pg_get_functiondef('public.dtu_tl_upsert_ae(uuid,text,text,text,text)'::regprocedure);
  d := replace(d, 'if v_norm is null then raise exception ''Email wajib diisi''; end if;', '');
  d := replace(d, 'btrim(p_email), v_norm, nullif(', 'nullif(btrim(p_email),''''), v_norm, nullif(');
  d := replace(d, 'email = btrim(p_email), email_norm = v_norm', 'email = nullif(btrim(p_email),''''), email_norm = v_norm');
  if position('Email wajib' in d) > 0 then raise exception 'patch 3 gagal'; end if;
  execute d;

  -- 4. Mutasi ke / dari orang yang belum punya login: BAST langsung terbit (tidak menunggu konfirmasi)
  d := pg_get_functiondef('public.dtu_transfer_create(text,uuid,text,uuid[],text,text,uuid,boolean)'::regprocedure);
  d := replace(d, '  if v_side = ''from'' and p_to_person is not null then',
'  if (v_side = ''from'' and p_to_person is not null and not exists (select 1 from public.dtu_person where id = p_to_person and auth_user_id is not null))
     or (v_side = ''to'' and g.auth_user_id is null) then
    update public.dtu_transfer set from_confirmed_at = coalesce(from_confirmed_at, now()), to_confirmed_at = now(), giver_absent = (v_side = ''to''),
      note = concat_ws('' · '', nullif(note,''''), case when v_side = ''from'' then ''Penerima belum punya login: BAST terbit otomatis'' else ''Pemegang belum punya login: BAST terbit otomatis'' end)
    where id = v_id;
    v_num := public.dtu_finalize_transfer(v_id);
    return jsonb_build_object(''id'', v_id, ''status'', ''approved'', ''number'', v_num, ''count'', array_length(v_ids,1), ''auto'', true);
  end if;
  if v_side = ''from'' and p_to_person is not null then');
  if position('BAST terbit otomatis' in d) = 0 then raise exception 'patch 4 gagal'; end if;
  execute d;
end $$;

-- 5. Setiap nama SM di roster otomatis punya akun SM (boleh tanpa email), supaya kartu bisa dipindah ke SM
create or replace function public.dtu_ensure_sm() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if nullif(btrim(new.sm),'') is not null and not exists (select 1 from public.dtu_person where role = 'sm' and upper(btrim(full_name)) = upper(btrim(new.sm))) then
    insert into public.dtu_person(sales_code, full_name, role, source, status)
    values ('SM-' || lpad(nextval('public.dtu_sm_code_seq')::text, 3, '0'), btrim(new.sm), 'sm', 'upload', 'active');
  end if;
  return null;
end $$;
drop trigger if exists dtu_ensure_sm_trg on public.dtu_person;
create trigger dtu_ensure_sm_trg after insert or update of sm on public.dtu_person
  for each row when (new.role in ('tl','ae') and new.sm is not null) execute function public.dtu_ensure_sm();
-- backfill
insert into public.dtu_person(sales_code, full_name, role, source, status)
select 'SM-' || lpad(nextval('public.dtu_sm_code_seq')::text, 3, '0'), s, 'sm', 'upload', 'active'
from (select distinct on (upper(btrim(sm))) btrim(sm) s from public.dtu_person where role in ('tl','ae') and nullif(btrim(sm),'') is not null) x
where not exists (select 1 from public.dtu_person p where p.role = 'sm' and upper(btrim(p.full_name)) = upper(x.s));
