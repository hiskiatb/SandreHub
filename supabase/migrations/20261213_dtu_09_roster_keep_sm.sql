-- Mode "ganti total" roster tidak menonaktifkan akun SM
do $$ declare d text; begin
  d := pg_get_functiondef('public.dtu_roster_import(jsonb,text,boolean,text)'::regprocedure);
  d := replace(d, 'where p.source=''upload'' and p.status=''active'' and p.sales_code not in', 'where p.source=''upload'' and p.role <> ''sm'' and p.status=''active'' and p.sales_code not in');
  execute d;
end $$;
