-- ============================================================================
-- mf_dse_no_sales — konfirmasi "hari ini memang tidak ada penjualan"
-- ----------------------------------------------------------------------------
-- Latar belakang (permintaan user, dari feedback partner di WA):
-- kalau suatu District (MC) memang BENAR-BENAR tidak ada penjualan di suatu
-- hari, sebelumnya satu-satunya cara "menandai sudah mengisi" adalah membuat
-- baris penjualan bernilai 0 untuk SETIAP DSE di District itu. Repot & niatnya
-- ambigu (0 karena tidak jualan, atau 0 karena asal isi?).
--
-- Tabel ini menyimpan KONFIRMASI eksplisit di level District + tanggal.
-- PENTING: ini HANYA memengaruhi STATUS PENGISIAN di Control Center.
-- Tabel ini tidak menyimpan nilai uang apa pun dan tidak pernah ikut dalam
-- perhitungan total penjualan. Kalau belakangan District itu ternyata mengisi
-- penjualan betulan di tanggal yang sama, data penjualan yang menang — tanda
-- ini otomatis diabaikan dan hitungan kembali ke "berapa DSE yang mengisi".
-- ============================================================================

create table if not exists public.mf_dse_no_sales (
  id                bigserial primary key,
  mc                text        not null,
  tanggal           date        not null,
  catatan           text,
  confirmed_by      uuid,
  confirmed_by_name text,
  created_at        timestamptz not null default now(),
  constraint mf_dse_no_sales_mc_tanggal_key unique (mc, tanggal)
);

create index if not exists mf_dse_no_sales_tanggal_idx on public.mf_dse_no_sales (tanggal);
create index if not exists mf_dse_no_sales_mc_idx      on public.mf_dse_no_sales (mc);

alter table public.mf_dse_no_sales enable row level security;

-- Hak akses mengikuti PERSIS pola mf_dse_prod_ar: siapa yang boleh mengisi
-- penjualan suatu District, dia juga yang boleh menandai "tidak ada penjualan".
drop policy if exists mf_dse_no_sales_select on public.mf_dse_no_sales;
create policy mf_dse_no_sales_select on public.mf_dse_no_sales
for select using (
  (exists (select 1 from public.profiles p
           where p.id = (select auth.uid())
             and (p.role = any (array['spm_sumatera','internal_ioh','ioh_north_sumatera','ioh_central_sumatera','ioh_south_sumatera'])
                  or public.mf_dse_admin_mc_has_access(mf_dse_no_sales.mc))))
  or (public.profile_has_role((select auth.uid()), 'admin_circle')  and public.mf_dse_admin_circle_has_access_mc(mc))
  or (public.profile_has_role((select auth.uid()), 'admin_partner') and public.mf_dse_admin_partner_has_access_mc(mc))
  or (public.profile_has_role((select auth.uid()), 'admin_region')  and public.mf_dse_admin_region_has_access_mc(mc))
  or public.mf_dse_admin_area_has_access_mc(mc)
);

drop policy if exists mf_dse_no_sales_insert on public.mf_dse_no_sales;
create policy mf_dse_no_sales_insert on public.mf_dse_no_sales
for insert with check (
  (exists (select 1 from public.profiles p
           where p.id = (select auth.uid())
             and (p.role = any (array['spm_sumatera','internal_ioh','ioh_north_sumatera','ioh_central_sumatera','ioh_south_sumatera'])
                  or public.mf_dse_admin_mc_has_access(mf_dse_no_sales.mc))))
  or (public.profile_has_role((select auth.uid()), 'admin_circle')  and public.mf_dse_admin_circle_has_access_mc(mc))
  or (public.profile_has_role((select auth.uid()), 'admin_partner') and public.mf_dse_admin_partner_has_access_mc(mc))
  or (public.profile_has_role((select auth.uid()), 'admin_region')  and public.mf_dse_admin_region_has_access_mc(mc))
  or public.mf_dse_admin_area_has_access_mc(mc)
);

drop policy if exists mf_dse_no_sales_update on public.mf_dse_no_sales;
create policy mf_dse_no_sales_update on public.mf_dse_no_sales
for update using (
  (exists (select 1 from public.profiles p
           where p.id = (select auth.uid())
             and (p.role = any (array['spm_sumatera','internal_ioh','ioh_north_sumatera','ioh_central_sumatera','ioh_south_sumatera'])
                  or public.mf_dse_admin_mc_has_access(mf_dse_no_sales.mc))))
  or (public.profile_has_role((select auth.uid()), 'admin_circle')  and public.mf_dse_admin_circle_has_access_mc(mc))
  or (public.profile_has_role((select auth.uid()), 'admin_partner') and public.mf_dse_admin_partner_has_access_mc(mc))
  or (public.profile_has_role((select auth.uid()), 'admin_region')  and public.mf_dse_admin_region_has_access_mc(mc))
  or public.mf_dse_admin_area_has_access_mc(mc)
);

-- CATATAN: beda dari mf_dse_prod_ar (yang DELETE-nya khusus SPM/IOH), di sini
-- yang boleh menandai juga boleh MEMBATALKAN tandanya sendiri - supaya kalau
-- salah tandai, District bisa langsung membatalkan tanpa minta tolong SPM.
drop policy if exists mf_dse_no_sales_delete on public.mf_dse_no_sales;
create policy mf_dse_no_sales_delete on public.mf_dse_no_sales
for delete using (
  (exists (select 1 from public.profiles p
           where p.id = (select auth.uid())
             and (p.role = any (array['spm_sumatera','internal_ioh','ioh_north_sumatera','ioh_central_sumatera','ioh_south_sumatera'])
                  or public.mf_dse_admin_mc_has_access(mf_dse_no_sales.mc))))
  or (public.profile_has_role((select auth.uid()), 'admin_circle')  and public.mf_dse_admin_circle_has_access_mc(mc))
  or (public.profile_has_role((select auth.uid()), 'admin_partner') and public.mf_dse_admin_partner_has_access_mc(mc))
  or (public.profile_has_role((select auth.uid()), 'admin_region')  and public.mf_dse_admin_region_has_access_mc(mc))
  or public.mf_dse_admin_area_has_access_mc(mc)
);
