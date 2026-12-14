-- Login Google selalu memilih baris roster AKTIF (penting setelah akun dipindah/dibuat ulang)
create or replace function public.dtu_link_me()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_norm text := public.dtu_email_norm(auth.email()); p public.dtu_person; v_tl public.dtu_person;
begin
  if auth.uid() is null then return jsonb_build_object('status','no_auth'); end if;
  select * into p from public.dtu_person where auth_user_id = auth.uid() and status = 'active' limit 1;
  if p.id is null then
    select * into p from public.dtu_person where email_norm = v_norm and status = 'active' order by updated_at desc limit 1;
    if p.id is null then
      if exists (select 1 from public.dtu_person where auth_user_id = auth.uid() or email_norm = v_norm) then
        return jsonb_build_object('status','inactive','email',auth.email()); end if;
      return jsonb_build_object('status','not_registered','email',auth.email());
    end if;
    if p.auth_user_id is not null and p.auth_user_id <> auth.uid() then
      return jsonb_build_object('status','linked_other','email',auth.email());
    end if;
    update public.dtu_person set auth_user_id = null where auth_user_id = auth.uid() and id <> p.id;
    update public.dtu_person set auth_user_id = auth.uid(), linked_at = now(), updated_at = now() where id = p.id returning * into p;
  end if;
  select * into v_tl from public.dtu_person where id = p.tl_id;
  return jsonb_build_object('status','ok','person', to_jsonb(p) - 'auth_user_id', 'tl', case when v_tl.id is null then null else jsonb_build_object('id',v_tl.id,'full_name',v_tl.full_name,'sales_code',v_tl.sales_code,'phone',v_tl.phone) end);
end $$;
