-- Fungsi yang memakai temp table: drop dulu bila masih ada di sesi yang sama
do $$ declare d text; begin
  d := pg_get_functiondef('public.dtu_roster_import(jsonb,text,boolean,text)'::regprocedure);
  d := replace(d, 'create temp table _r on commit drop as', 'drop table if exists _r; create temp table _r on commit drop as');
  execute d;
  d := pg_get_functiondef('public.dtu_ga_apply(uuid,uuid,date,text,jsonb,boolean)'::regprocedure);
  d := replace(d, 'create temp table _g on commit drop as', 'drop table if exists _g; create temp table _g on commit drop as');
  d := replace(d, 'create temp table _m on commit drop as', 'drop table if exists _m; create temp table _m on commit drop as');
  execute d;
end $$;
