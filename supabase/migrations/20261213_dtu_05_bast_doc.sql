create or replace function public.dtu_bast_doc(p_bast uuid default null, p_verif text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b public.dtu_bast; v_ok boolean;
begin
  select * into b from public.dtu_bast where (p_bast is not null and id = p_bast) or (p_verif is not null and verif_code = upper(btrim(p_verif))) limit 1;
  if b.id is null then return null; end if;
  v_ok := coalesce(auth.role(),'') = 'service_role' or public.dtu_can_see_card(b.mdi, b.branch, b.tl_id, null, b.sender_id)
          or (p_verif is not null and public.dtu_is_dashboard_user());
  if not v_ok then raise exception 'Tidak berhak'; end if;
  return jsonb_build_object(
    'bast', to_jsonb(b),
    'program_name', (select name from public.dtu_program where id = b.program_id),
    'app_url', (select value from public.dtu_setting where key = 'app_url'),
    'tl', (select jsonb_build_object('full_name', full_name, 'sales_code', sales_code, 'city', city, 'email', email) from public.dtu_person where id = b.tl_id),
    'sender', (select jsonb_build_object('name', coalesce(full_name, email), 'email', email,
               'label', case when (select uploaded_by_role from public.dtu_whitelist_batch wb join public.dtu_msisdn m on m.batch_id = wb.id join public.dtu_handover_item i on i.msisdn_id = m.id where i.handover_id = b.handover_id limit 1) = 'admin_area' then 'Admin Area'
                             when (select uploaded_by_role from public.dtu_whitelist_batch wb join public.dtu_msisdn m on m.batch_id = wb.id join public.dtu_handover_item i on i.msisdn_id = m.id where i.handover_id = b.handover_id limit 1) = 'spm_sumatera' then 'SPM Sumatera'
                             else 'Admin Partner' end) from public.profiles where id = b.sender_id),
    'circle', (select jsonb_build_object('name', coalesce(pr.full_name, pr.email)) from public.dtu_handover_item i join public.dtu_msisdn m on m.id = i.msisdn_id join public.profiles pr on pr.id = m.verified_by where i.handover_id = b.handover_id limit 1),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('msisdn', m.msisdn, 'handed', i.handed) order by i.handed desc, m.msisdn), '[]'::jsonb)
              from public.dtu_handover_item i join public.dtu_msisdn m on m.id = i.msisdn_id where i.handover_id = b.handover_id)
  );
end $$;
