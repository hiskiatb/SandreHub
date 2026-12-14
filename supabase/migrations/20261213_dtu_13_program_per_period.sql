-- Program DTU per periode (mulai Desember 2026), dibuat SPM dari dashboard
create unique index if not exists dtu_program_period_uq on public.dtu_program(period);

create or replace function public.dtu_create_program(p_period text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_m int; v_y int;
begin
  if not public.dtu_is_spm() then raise exception 'Hanya SPM yang bisa membuat program'; end if;
  if p_period !~ '^\d{4}-\d{2}$' or p_period < '2026-12' then raise exception 'Periode mulai Desember 2026'; end if;
  v_y := split_part(p_period, '-', 1)::int; v_m := split_part(p_period, '-', 2)::int;
  insert into public.dtu_program(name, period)
  values ('DTU ' || (array['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'])[v_m] || ' ' || v_y || ' — SP NICE (Vanity Number)', p_period)
  on conflict (period) do update set status = 'active'
  returning id into v_id;
  return v_id;
end $$;

do $$ declare d text; begin
  d := pg_get_functiondef('public.dtu_report_case(uuid,text,text,text)'::regprocedure);
  d := replace(d, 'select id from public.dtu_program where status=''active'' order by created_at limit 1', 'select coalesce((select program_id from public.dtu_allocation where id = p_allocation), (select id from public.dtu_program where status=''active'' order by period desc limit 1))');
  execute d;
end $$;
