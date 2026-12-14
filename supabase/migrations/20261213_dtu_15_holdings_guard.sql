-- DTU 15: dtu_holdings hanya boleh dibaca oleh pemegang sendiri, atasannya, atau SPM
create or replace function public.dtu_holdings(p_person uuid)
returns setof public.dtu_msisdn language plpgsql stable security definer set search_path = public as $$
declare r text;
begin
  if not (p_person = public.dtu_me() or public.dtu_is_spm() or public.dtu_person_under_me(p_person) or coalesce(auth.role(),'') = 'service_role' or current_user in ('postgres','supabase_admin')) then
    raise exception 'Tidak berhak melihat kartu orang ini'; end if;
  select role into r from public.dtu_person where id = p_person;
  return query select m.* from public.dtu_msisdn m
   where m.transfer_id is null and m.ga_date is null and coalesce(m.usage,0) = 0
     and ((r = 'ae' and m.ae_id = p_person and m.status = 'di_ae')
       or (r = 'tl' and m.tl_id = p_person and m.status = 'bast' and m.ae_id is null)
       or (r = 'sm' and m.sm_id = p_person and m.status = 'di_sm'))
   order by m.msisdn;
end $$;
