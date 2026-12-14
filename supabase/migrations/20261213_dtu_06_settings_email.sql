create or replace function public.dtu_set_email_cc(p_kind text, p_cc_type text, p_value text, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.dtu_is_spm() then raise exception 'Hanya SPM'; end if;
  if p_active then
    insert into public.dtu_email_cc(kind, cc_type, value, active) values (p_kind, p_cc_type, lower(btrim(p_value)), true)
    on conflict (kind, cc_type, value) do update set active = true;
  else
    delete from public.dtu_email_cc where kind = p_kind and cc_type = p_cc_type and value = lower(btrim(p_value));
  end if;
end $$;

create or replace function public.dtu_set_setting(p_key text, p_value text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.dtu_is_spm() then raise exception 'Hanya SPM'; end if;
  if p_key not in ('app_url') then raise exception 'Pengaturan tidak dikenal'; end if;
  insert into public.dtu_setting(key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- Daftar email per role (untuk penerima/CC otomatis), dipakai dispatcher (service role)
create or replace function public.dtu_role_emails(p_role text)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct lower(p.email)), array[]::text[]) from public.profiles p
  where p.email is not null and (p.role = p_role or exists (select 1 from public.profile_extra_roles e where e.profile_id = p.id and e.role = p_role));
$$;
revoke all on function public.dtu_role_emails(text) from public, anon, authenticated;

create or replace function public.dtu_dispatch_ping(p_daily boolean default false)
returns void language plpgsql security definer set search_path = public, vault as $$
declare v_url text := (select value from public.dtu_setting where key = 'app_url'); v_secret text;
begin
  if not p_daily and not exists (select 1 from public.dtu_email_outbox where status = 'pending') then return; end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'dtu_push_webhook_secret';
  perform net.http_post(url := rtrim(v_url, '/') || '/api/dtu/email-dispatch',
    headers := jsonb_build_object('Content-Type','application/json','x-dtu-secret', v_secret),
    body := jsonb_build_object('daily_report', p_daily), timeout_milliseconds := 30000);
end $$;
revoke all on function public.dtu_dispatch_ping(boolean) from public, anon, authenticated;

select cron.schedule('dtu_email_dispatch', '*/5 * * * *', $$select public.dtu_dispatch_ping(false)$$);
select cron.schedule('dtu_daily_report', '0 5 * * *', $$select public.dtu_dispatch_ping(true)$$);
