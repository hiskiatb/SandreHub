-- SandraHub Mobile: begitu email didaftarkan / diaktifkan, layar "Email belum terdaftar"
-- yang sedang terbuka langsung diberi tahu lewat Realtime broadcast lalu masuk otomatis.
create or replace function public.sandra_access_topic_for(p_email text)
returns text language sql immutable set search_path = public, extensions as $$
  select 'sm-access-' || substr(encode(extensions.digest(coalesce(public.dtu_email_norm(p_email), lower(btrim(p_email))), 'sha256'), 'hex'), 1, 32);
$$;

create or replace function public.sandra_access_topic()
returns text language sql stable security definer set search_path = public as $$
  select case when auth.email() is null then null else public.sandra_access_topic_for(auth.email()) end;
$$;
revoke all on function public.sandra_access_topic() from public, anon;
grant execute on function public.sandra_access_topic() to authenticated;

create or replace function public.sandra_access_notify(p_email text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if nullif(btrim(p_email),'') is null then return; end if;
  begin
    perform realtime.send(jsonb_build_object('at', now()), 'access', public.sandra_access_topic_for(p_email), false);
  exception when others then null; -- notifikasi tidak boleh menggagalkan perubahan data
  end;
end $$;
revoke all on function public.sandra_access_notify(text) from public, anon, authenticated;

create or replace function public.dtu_person_access_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is not null and new.status = 'active'
     and (tg_op = 'INSERT' or new.email_norm is distinct from old.email_norm or new.status is distinct from old.status) then
    perform public.sandra_access_notify(new.email);
  end if;
  return null;
end $$;
drop trigger if exists dtu_person_access_push on public.dtu_person;
create trigger dtu_person_access_push after insert or update of email, email_norm, status on public.dtu_person
  for each row execute function public.dtu_person_access_trg();

create or replace function public.profiles_access_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is not null and new.role is not null and (tg_op = 'INSERT' or new.role is distinct from old.role) then
    perform public.sandra_access_notify(new.email);
  end if;
  return null;
end $$;
drop trigger if exists profiles_access_push on public.profiles;
create trigger profiles_access_push after insert or update of role on public.profiles
  for each row execute function public.profiles_access_trg();
