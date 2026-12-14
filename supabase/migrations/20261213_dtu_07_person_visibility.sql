-- (digantikan oleh dtu_08_sm_preview yang menambah akses SM)
drop policy if exists dtu_person_sel on public.dtu_person;
create policy dtu_person_sel on public.dtu_person for select to authenticated using (
  public.dtu_is_spm() or public.dtu_is_circle()
  or ((public.dtu_has('admin_partner') or public.dtu_has('admin_area')) and role = 'tl' and status = 'active')
  or auth_user_id = auth.uid()
  or (public.dtu_me() is not null and (tl_id = public.dtu_me() or id = public.dtu_my_tl()))
  or ((public.dtu_has('admin_partner') or public.dtu_has('admin_area')) and exists (
        select 1 from public.dtu_msisdn m where (m.ae_id = dtu_person.id or m.tl_id = dtu_person.id)
          and (m.uploader_id = auth.uid() or upper(m.mdi) = any(public.dtu_my_mdis()) or upper(m.branch) = any(public.dtu_my_branches()))))
);
