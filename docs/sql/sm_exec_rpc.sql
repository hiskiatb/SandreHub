-- Smart Mail Sumatera (SandraHub): jalankan SQL aplikasi lewat service role (tanpa password database).
-- Dipakai lib/smartMail/db.js di Vercel. Hanya role service_role yang boleh memanggil fungsi ini.
create or replace function public.sm_exec(q text, params jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
  s text := '';
  sisa text := q;
  p int;
  k text;
  idx int;
  r jsonb;
begin
  -- Ganti placeholder $1, $2, ... dengan literal yang di-quote dengan aman, dalam SATU kali scan
  -- (nilai parameter yang mengandung "$1" tidak ikut terganti).
  loop
    p := strpos(sisa, '$');
    exit when p = 0;
    s := s || substr(sisa, 1, p - 1);
    sisa := substr(sisa, p + 1);
    k := substring(sisa from '^[0-9]+');
    if k is null then
      s := s || '$';
    else
      idx := k::int;
      s := s || case when params -> (idx - 1) is null or jsonb_typeof(params -> (idx - 1)) = 'null'
                     then 'NULL' else quote_literal(params ->> (idx - 1)) end;
      sisa := substr(sisa, length(k) + 1);
    end if;
  end loop;
  s := s || sisa;
  if s ~* '^\s*(select|with)\M' or s ~* '\mreturning\M' then
    execute format('with t as (%s) select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from t', s) into r;
    return jsonb_build_object('rows', r, 'rowCount', jsonb_array_length(r));
  else
    execute s;
    get diagnostics n = row_count;
    return jsonb_build_object('rows', '[]'::jsonb, 'rowCount', n);
  end if;
end
$$;

revoke all on function public.sm_exec(text, jsonb) from public, anon, authenticated;
grant execute on function public.sm_exec(text, jsonb) to service_role;
