-- TL boleh mengganti email AE kapan saja: login lama dilepas, AE masuk lagi dengan
-- Gmail baru, riwayat kartu tetap (id orang tidak berubah).
do $$ declare d text; begin
  d := pg_get_functiondef('public.dtu_tl_upsert_ae(uuid,text,text,text,text)'::regprocedure);
  d := replace(d, 'if v_ae.auth_user_id is not null then raise exception ''Email tidak bisa diubah karena AE sudah pernah login''; end if;', 'if v_norm is null then raise exception ''Email wajib diisi''; end if;');
  d := replace(d, 'update public.dtu_person set full_name = btrim(p_full_name), email = btrim(p_email), email_norm = v_norm,',
                  'update public.dtu_person set full_name = btrim(p_full_name), email = btrim(p_email), email_norm = v_norm,
    auth_user_id = case when v_norm is distinct from v_ae.email_norm then null else auth_user_id end,
    linked_at = case when v_norm is distinct from v_ae.email_norm then null else linked_at end,');
  execute d;
end $$;
