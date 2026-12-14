-- SandraHub Mobile: peran yang benar-benar aktif. Peran admin berbasis mapping
-- (MC/Area/Partner/Circle/Region) hanya dihitung bila email masih ada di mapping-nya,
-- supaya role lama yang tertinggal di profiles tidak memberi akses.
create or replace function public.sandra_mobile_roles()
returns text[] language plpgsql stable security definer set search_path = public as $$
declare r text[] := public.my_roles(); e text := lower(coalesce(auth.email(), '')); out text[] := '{}'; x text; ok boolean;
begin
  foreach x in array coalesce(r, '{}') loop
    ok := case x
      when 'admin_mc'      then coalesce((public.mf_dse_admin_mc_lookup(e)->>'found')::boolean, false)
      when 'admin_area'    then coalesce((public.mf_dse_admin_area_lookup(e)->>'found')::boolean, false)
      when 'admin_partner' then coalesce((public.mf_dse_admin_partner_lookup(e)->>'found')::boolean, false)
      when 'admin_circle'  then coalesce((public.mf_dse_admin_circle_lookup(e)->>'found')::boolean, false)
      when 'admin_region'  then coalesce((public.mf_dse_admin_region_lookup(e)->>'found')::boolean, false)
      else true end;
    if ok then out := out || x; end if;
  end loop;
  return out;
end $$;
revoke all on function public.sandra_mobile_roles() from public, anon;
grant execute on function public.sandra_mobile_roles() to authenticated;
