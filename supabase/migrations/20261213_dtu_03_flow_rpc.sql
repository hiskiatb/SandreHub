-- Alur kartu: serah terima MDI->TL + BAST, alokasi TL->AE, scan terima, delivery,
-- upload GA/usage, statistik, pengingat terjadwal.
create or replace function public.dtu_roman(m int) returns text language sql immutable as $$
  select (array['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'])[m]; $$;

-- ── Serah terima MDI -> TL ── (dtu_tl_overview diganti versi berparameter di dtu_08)
create or replace function public.dtu_tl_overview()
returns jsonb language sql stable security definer set search_path = public as $$
  with me as (select public.dtu_me() id),
  ready as (
    select m.uploader_id sender_id, m.mdi, m.branch,
           count(*) filter (where m.status='verified' and m.handover_id is null and m.ga_date is null and coalesce(m.usage,0)=0) ready,
           count(*) filter (where m.status='uploaded') waiting
    from public.dtu_msisdn m, me where m.tl_id = me.id and m.status in ('verified','uploaded')
    group by 1,2,3),
  ho as (select h.* from public.dtu_handover h, me where h.tl_id = me.id and h.status in ('awaiting_tl','awaiting_sender','awaiting_tl_ack'))
  select jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object('sender_id', r.sender_id, 'mdi', r.mdi, 'branch', r.branch, 'ready', r.ready, 'waiting', r.waiting,
        'sender_name', (select coalesce(full_name, email) from public.profiles where id = r.sender_id)) order by r.mdi, r.branch) from ready r), '[]'::jsonb),
    'handovers', coalesce((select jsonb_agg(to_jsonb(h) || jsonb_build_object(
        'handed', (select count(*) from public.dtu_handover_item i where i.handover_id = h.id and i.handed),
        'sender_name', (select coalesce(full_name, email) from public.profiles where id = h.sender_id)) order by h.created_at desc) from ho h), '[]'::jsonb),
    'stock', (select count(*) from public.dtu_msisdn m, me where m.tl_id = me.id and m.status='bast' and m.ae_id is null),
    'open_alloc', (select coalesce(sum(a.qty - (select count(*) from public.dtu_msisdn x where x.allocation_id = a.id)),0) from public.dtu_allocation a, me where a.tl_id = me.id and a.status='open')
  ) where (select id from me) is not null;
$$;

create or replace function public.dtu_tl_submit_count(p_sender uuid, p_mdi text, p_branch text, p_count int, p_handover uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.dtu_me(); h public.dtu_handover; v_n int;
begin
  if v_me is null or public.dtu_me_role() <> 'tl' then raise exception 'Hanya TL'; end if;
  if p_count is null or p_count < 0 then raise exception 'Jumlah tidak valid'; end if;
  if p_handover is not null then
    select * into h from public.dtu_handover where id = p_handover for update;
    if h.id is null or h.tl_id <> v_me or h.status <> 'awaiting_tl' then raise exception 'Serah terima tidak bisa dikirim ulang'; end if;
    update public.dtu_handover_item set handed = true where handover_id = h.id;
    update public.dtu_handover set tl_count = p_count, status = 'awaiting_sender', round = round + 1, updated_at = now() where id = h.id returning * into h;
  else
    if exists (select 1 from public.dtu_handover where tl_id = v_me and sender_id = p_sender and mdi = p_mdi and branch = p_branch and status in ('awaiting_tl','awaiting_sender','awaiting_tl_ack')) then
      raise exception 'Masih ada serah terima yang belum selesai untuk pengirim ini'; end if;
    select count(*) into v_n from public.dtu_msisdn where tl_id = v_me and uploader_id = p_sender and mdi = p_mdi and branch = p_branch
      and status = 'verified' and handover_id is null and ga_date is null and coalesce(usage,0) = 0;
    if v_n = 0 then raise exception 'Tidak ada kartu siap diserahkan'; end if;
    insert into public.dtu_handover(program_id, tl_id, sender_id, mdi, branch, status, expected_count, tl_count)
    select (select program_id from public.dtu_msisdn where tl_id = v_me and uploader_id = p_sender limit 1), v_me, p_sender, p_mdi, p_branch, 'awaiting_sender', v_n, p_count
    returning * into h;
    with c as (update public.dtu_msisdn set handover_id = h.id, updated_at = now()
               where tl_id = v_me and uploader_id = p_sender and mdi = p_mdi and branch = p_branch
                 and status = 'verified' and handover_id is null and ga_date is null and coalesce(usage,0) = 0 returning id)
    insert into public.dtu_handover_item(handover_id, msisdn_id) select h.id, id from c;
  end if;
  insert into public.dtu_handover_log(handover_id, round, action, count, actor, actor_label)
  values (h.id, h.round, 'tl_submit', p_count, auth.uid(), (select full_name from public.dtu_person where id = v_me));
  perform public.dtu_email_enqueue('awaiting_sender', h.id, null);
  return to_jsonb(h);
end $$;

create or replace function public.dtu_finalize_handover(p_handover uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare h public.dtu_handover; v_seq int; v_bast uuid; v_num text; v_handed uuid[]; v_not uuid[];
begin
  select * into h from public.dtu_handover where id = p_handover for update;
  perform pg_advisory_xact_lock(hashtext('dtu_bast_' || h.program_id::text));
  select coalesce(max(seq),0) + 1 into v_seq from public.dtu_bast where program_id = h.program_id;
  v_num := lpad(v_seq::text, 3, '0') || '/DTU-VN/BAST/' || public.dtu_roman(extract(month from now() at time zone 'Asia/Jakarta')::int) || '/' || extract(year from now() at time zone 'Asia/Jakarta')::int;
  select array_agg(msisdn_id) filter (where handed), array_agg(msisdn_id) filter (where not handed) into v_handed, v_not
    from public.dtu_handover_item where handover_id = h.id;
  insert into public.dtu_bast(number, seq, program_id, handover_id, tl_id, sender_id, mdi, branch, expected_count, handed_count, verif_code, tl_confirmed_at, sender_confirmed_at)
  values (v_num, v_seq, h.program_id, h.id, h.tl_id, h.sender_id, h.mdi, h.branch, h.expected_count, coalesce(array_length(v_handed,1),0),
          'DTU-' || upper(substr(md5(random()::text),1,4)) || '-' || upper(substr(md5(random()::text),1,4)), now(), now())
  returning id into v_bast;
  update public.dtu_msisdn set status = 'bast', bast_id = v_bast, updated_at = now() where id = any(v_handed);
  update public.dtu_msisdn set handover_id = null, updated_at = now() where id = any(v_not);
  perform public.dtu_log_event(v_handed, 'verified', 'bast', 'BAST ' || v_num);
  update public.dtu_handover set status = 'approved', bast_id = v_bast, updated_at = now() where id = h.id;
  insert into public.dtu_handover_log(handover_id, round, action, count, actor) values (h.id, h.round, 'bast', coalesce(array_length(v_handed,1),0), auth.uid());
  perform public.dtu_email_enqueue('bast', v_bast, null);
  perform public.dtu_push(array[h.tl_id], 'bast', 'BAST terbit', 'BAST ' || v_num || ' terbit untuk ' || coalesce(array_length(v_handed,1),0) || ' kartu.', '/dtu?tab=ambil');
  return v_bast;
end $$;
revoke all on function public.dtu_finalize_handover(uuid) from public, anon, authenticated;

create or replace function public.dtu_sender_respond(p_handover uuid, p_action text, p_note text default null, p_not_handed uuid[] default null, p_handed_msisdns text[] default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare h public.dtu_handover; v_handed int; v_bast uuid;
begin
  select * into h from public.dtu_handover where id = p_handover for update;
  if h.id is null or not (h.sender_id = auth.uid() or public.dtu_is_spm()) then raise exception 'Hanya pengirim whitelist ini yang bisa menyetujui'; end if;
  if h.status <> 'awaiting_sender' then raise exception 'Serah terima tidak menunggu persetujuan Anda'; end if;
  if p_action = 'approve' then
    if h.tl_count <> h.expected_count then raise exception 'Jumlah TL berbeda. Tandai MSISDN yang tidak diserahkan atau tolak.'; end if;
    insert into public.dtu_handover_log(handover_id, round, action, count, note, actor) values (h.id, h.round, 'sender_approve', h.tl_count, p_note, auth.uid());
    v_bast := public.dtu_finalize_handover(h.id);
    return jsonb_build_object('status','approved','bast_id', v_bast);
  elsif p_action = 'reject' then
    update public.dtu_handover set status = 'awaiting_tl', last_note = p_note, updated_at = now() where id = h.id;
    insert into public.dtu_handover_log(handover_id, round, action, count, note, actor) values (h.id, h.round, 'sender_reject', h.tl_count, p_note, auth.uid());
    perform public.dtu_push(array[h.tl_id], 'handover_reject', 'Jumlah ditolak pengirim', 'Hitung ulang kartu dari ' || h.mdi || '. Catatan: ' || coalesce(p_note,'-'), '/dtu?tab=ambil');
    return jsonb_build_object('status','awaiting_tl');
  elsif p_action = 'mark' then
    if p_handed_msisdns is not null then
      update public.dtu_handover_item i set handed = (m.msisdn = any(p_handed_msisdns))
        from public.dtu_msisdn m where m.id = i.msisdn_id and i.handover_id = h.id;
    else
      update public.dtu_handover_item set handed = not (msisdn_id = any(coalesce(p_not_handed, array[]::uuid[]))) where handover_id = h.id;
    end if;
    select count(*) into v_handed from public.dtu_handover_item where handover_id = h.id and handed;
    if v_handed <> h.tl_count then
      raise exception 'Kartu yang ditandai diserahkan (%) belum sama dengan hitungan TL (%)', v_handed, h.tl_count; end if;
    update public.dtu_handover set status = 'awaiting_tl_ack', last_note = p_note, updated_at = now() where id = h.id;
    insert into public.dtu_handover_log(handover_id, round, action, count, note, actor) values (h.id, h.round, 'sender_mark', v_handed, p_note, auth.uid());
    perform public.dtu_push(array[h.tl_id], 'handover_mark', 'Selisih ditandai pengirim', (h.expected_count - v_handed) || ' MSISDN ditandai tidak diserahkan. Mohon periksa dan setujui.', '/dtu?tab=ambil');
    return jsonb_build_object('status','awaiting_tl_ack','handed', v_handed);
  end if;
  raise exception 'Aksi tidak dikenal';
end $$;

create or replace function public.dtu_tl_ack(p_handover uuid, p_accept boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare h public.dtu_handover; v_bast uuid;
begin
  select * into h from public.dtu_handover where id = p_handover for update;
  if h.id is null or h.tl_id <> public.dtu_me() or h.status <> 'awaiting_tl_ack' then raise exception 'Tidak bisa diproses'; end if;
  if p_accept then
    insert into public.dtu_handover_log(handover_id, round, action, note, actor) values (h.id, h.round, 'tl_accept', p_note, auth.uid());
    v_bast := public.dtu_finalize_handover(h.id);
    return jsonb_build_object('status','approved','bast_id', v_bast);
  end if;
  update public.dtu_handover set status = 'awaiting_tl', last_note = p_note, updated_at = now() where id = h.id;
  insert into public.dtu_handover_log(handover_id, round, action, note, actor) values (h.id, h.round, 'tl_reject', p_note, auth.uid());
  perform public.dtu_email_enqueue('awaiting_sender', h.id, jsonb_build_object('tl_rejected', true, 'note', p_note));
  return jsonb_build_object('status','awaiting_tl');
end $$;

create or replace function public.dtu_claim(p_bast uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b public.dtu_bast;
begin
  select * into b from public.dtu_bast where id = p_bast;
  if b.id is null or not (b.sender_id = auth.uid() or public.dtu_is_spm() or upper(b.mdi) = any(public.dtu_my_mdis()) or upper(b.branch) = any(public.dtu_my_branches())) then
    raise exception 'Tidak berhak'; end if;
  update public.dtu_bast set claim_at = coalesce(claim_at, now()), claim_by = coalesce(claim_by, auth.uid()) where id = b.id;
end $$;

-- ── Alokasi TL -> AE ──
create or replace function public.dtu_tl_available()
returns int language sql stable security definer set search_path = public as $$
  select (select count(*) from public.dtu_msisdn where tl_id = public.dtu_me() and status = 'bast' and ae_id is null)::int
       - (select coalesce(sum(a.qty - (select count(*) from public.dtu_msisdn x where x.allocation_id = a.id)),0)
            from public.dtu_allocation a where a.tl_id = public.dtu_me() and a.status = 'open')::int;
$$;

create or replace function public.dtu_tl_allocate(p_ae uuid, p_qty int)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.dtu_me(); v_id uuid; v_ae public.dtu_person;
begin
  if public.dtu_me_role() <> 'tl' then raise exception 'Hanya TL'; end if;
  select * into v_ae from public.dtu_person where id = p_ae;
  if v_ae.id is null or v_ae.tl_id <> v_me or v_ae.status <> 'active' then raise exception 'AE bukan anggota aktif tim Anda'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Jumlah harus lebih dari 0'; end if;
  if p_qty > public.dtu_tl_available() then raise exception 'Jumlah melebihi kartu yang belum dialokasikan (%)', public.dtu_tl_available(); end if;
  insert into public.dtu_allocation(program_id, tl_id, ae_id, qty, created_by)
  values ((select program_id from public.dtu_msisdn where tl_id = v_me and status='bast' limit 1), v_me, p_ae, p_qty, auth.uid()) returning id into v_id;
  perform public.dtu_push(array[p_ae], 'allocation', 'Kartu dialokasikan ke Anda',
    (select full_name from public.dtu_person where id = v_me) || ' mengalokasikan ' || p_qty || ' kartu. Ketuk untuk scan terima.', '/dtu?tab=terima');
  return v_id;
end $$;

create or replace function public.dtu_tl_update_allocation(p_id uuid, p_qty int)
returns void language plpgsql security definer set search_path = public as $$
declare a public.dtu_allocation; v_rec int;
begin
  select * into a from public.dtu_allocation where id = p_id for update;
  if a.id is null or a.tl_id <> public.dtu_me() or a.status = 'cancelled' then raise exception 'Alokasi tidak ditemukan'; end if;
  select count(*) into v_rec from public.dtu_msisdn where allocation_id = a.id;
  if p_qty = 0 or p_qty is null then
    update public.dtu_allocation set status = case when v_rec > 0 then 'done' else 'cancelled' end, qty = greatest(v_rec, 1), updated_at = now() where id = a.id;
    return;
  end if;
  if p_qty < v_rec then raise exception 'Jumlah tidak boleh kurang dari kartu yang sudah diterima (%)', v_rec; end if;
  if p_qty - a.qty > public.dtu_tl_available() then raise exception 'Tambahan melebihi stok yang belum dialokasikan'; end if;
  update public.dtu_allocation set qty = p_qty, status = case when p_qty = v_rec then 'done' else 'open' end, updated_at = now() where id = a.id;
end $$;

create or replace function public.dtu_flag_ga_card(p_id uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.dtu_msisdn;
begin
  select * into m from public.dtu_msisdn where id = p_id;
  if m.ga_before_delivery then return; end if;
  update public.dtu_msisdn set ga_before_delivery = true, status = 'retur', retur_reason = 'GA sebelum delivery', retur_at = now(), updated_at = now() where id = p_id;
  insert into public.dtu_case(program_id, type, tl_id, ae_id, allocation_id, msisdn_id, note) values (m.program_id, 'ga_sebelum_delivery', m.tl_id, m.ae_id, m.allocation_id, m.id, p_note);
  perform public.dtu_log_event(array[p_id], m.status, 'retur', 'GA sebelum delivery');
  perform public.dtu_email_enqueue('retur', m.uploader_id, jsonb_build_object('msisdn_ids', jsonb_build_array(m.id)));
end $$;
revoke all on function public.dtu_flag_ga_card(uuid, text) from public, anon, authenticated;

create or replace function public.dtu_scan_receive(p_raw text, p_ae uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_me public.dtu_person; v_ae uuid; v_tl uuid; s text := public.dtu_norm_msisdn(p_raw); m public.dtu_msisdn; a public.dtu_allocation; v_rec int;
begin
  select * into v_me from public.dtu_person where id = public.dtu_me();
  if v_me.id is null then raise exception 'Akun belum terdaftar'; end if;
  if p_ae is null then
    if v_me.role <> 'ae' then raise exception 'Pilih AE yang menerima'; end if;
    v_ae := v_me.id; v_tl := v_me.tl_id;
  else
    if v_me.role <> 'tl' or not exists (select 1 from public.dtu_person where id = p_ae and tl_id = v_me.id and status='active') then raise exception 'AE bukan anggota tim Anda'; end if;
    v_ae := p_ae; v_tl := v_me.id;
  end if;
  select * into m from public.dtu_msisdn where msisdn = s and tl_id = v_tl order by created_at desc limit 1;
  if m.id is null then return jsonb_build_object('ok', false, 'msisdn', s, 'reason', 'Kartu tidak ada di stok TL'); end if;
  if m.ae_id = v_ae and m.status in ('di_ae','delivered','ga','usage') then return jsonb_build_object('ok', false, 'msisdn', s, 'reason', 'Kartu sudah Anda terima', 'duplicate', true); end if;
  if m.ae_id is not null then return jsonb_build_object('ok', false, 'msisdn', s, 'reason', 'Kartu sudah diterima AE lain'); end if;
  if m.ga_date is not null or coalesce(m.usage,0) > 0 then
    perform public.dtu_flag_ga_card(m.id, 'Terdeteksi saat scan terima');
    return jsonb_build_object('ok', false, 'msisdn', s, 'reason', 'Kartu sudah GA, tidak boleh diterima. Kembalikan ke TL.');
  end if;
  if m.status <> 'bast' then return jsonb_build_object('ok', false, 'msisdn', s, 'reason', 'Kartu belum diserahkan ke TL (status ' || m.status || ')'); end if;
  select a2.* into a from public.dtu_allocation a2
   where a2.ae_id = v_ae and a2.tl_id = v_tl and a2.status = 'open'
     and a2.qty > (select count(*) from public.dtu_msisdn x where x.allocation_id = a2.id)
   order by a2.created_at limit 1 for update;
  if a.id is null then return jsonb_build_object('ok', false, 'msisdn', s, 'reason', 'Tidak ada alokasi terbuka, atau jumlah alokasi sudah terpenuhi'); end if;
  update public.dtu_msisdn set ae_id = v_ae, allocation_id = a.id, status = 'di_ae', received_at = now(), received_by_tl = (p_ae is not null), updated_at = now() where id = m.id;
  perform public.dtu_log_event(array[m.id], 'bast', 'di_ae', case when p_ae is not null then 'Discan TL atas nama AE' end);
  select count(*) into v_rec from public.dtu_msisdn where allocation_id = a.id;
  if v_rec >= a.qty then
    update public.dtu_allocation set status = 'done', updated_at = now() where id = a.id;
    perform public.dtu_push(array[v_tl], 'received', 'Kartu diterima AE',
      (select full_name from public.dtu_person where id = v_ae) || ' sudah menerima ' || v_rec || '/' || a.qty || ' kartu.', '/dtu?tab=tim');
  end if;
  return jsonb_build_object('ok', true, 'msisdn', s, 'received', v_rec, 'qty', a.qty, 'allocation_id', a.id);
end $$;

create or replace function public.dtu_tl_pull_back(p_msisdn_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare m public.dtu_msisdn;
begin
  select * into m from public.dtu_msisdn where id = p_msisdn_id for update;
  if m.id is null or m.tl_id <> public.dtu_me() or m.status <> 'di_ae' then raise exception 'Kartu tidak bisa ditarik'; end if;
  update public.dtu_msisdn set status = 'bast', ae_id = null, allocation_id = null, received_at = null, updated_at = now() where id = m.id;
  update public.dtu_allocation set status = 'open', updated_at = now() where id = m.allocation_id and status = 'done';
  perform public.dtu_log_event(array[m.id], 'di_ae', 'bast', coalesce(p_note, 'Ditarik TL'));
end $$;

create or replace function public.dtu_report_case(p_allocation uuid, p_type text, p_note text, p_raw text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_me public.dtu_person; v_id uuid; v_m uuid; v_tl uuid;
begin
  select * into v_me from public.dtu_person where id = public.dtu_me();
  if v_me.id is null then raise exception 'Akun belum terdaftar'; end if;
  v_tl := case when v_me.role = 'tl' then v_me.id else v_me.tl_id end;
  if p_raw is not null then select id into v_m from public.dtu_msisdn where msisdn = public.dtu_norm_msisdn(p_raw) and tl_id = v_tl limit 1; end if;
  insert into public.dtu_case(program_id, type, tl_id, ae_id, allocation_id, msisdn_id, note, created_by)
  values ((select id from public.dtu_program where status='active' order by created_at limit 1), coalesce(p_type,'selisih_terima'), v_tl,
          case when v_me.role='ae' then v_me.id end, p_allocation, v_m, p_note, auth.uid())
  returning id into v_id;
  if v_me.role = 'ae' then
    perform public.dtu_push(array[v_tl], 'case', 'Selisih dilaporkan AE', v_me.full_name || ': ' || coalesce(p_note,'-'), '/dtu?tab=selisih');
  end if;
  return v_id;
end $$;

create or replace function public.dtu_resolve_case(p_id uuid, p_resolution text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.dtu_case set status = 'resolved', resolution = p_resolution, resolved_by = auth.uid(), resolved_at = now()
  where id = p_id and status = 'open' and (tl_id = public.dtu_me() or public.dtu_is_spm() or public.dtu_is_circle());
  if not found then raise exception 'Kasus tidak ditemukan'; end if;
end $$;

-- ── Delivery ──
create or replace function public.dtu_deliver(p_raw text, p_ftth text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.dtu_me(); s text := public.dtu_norm_msisdn(p_raw); f text := regexp_replace(coalesce(p_ftth,''), '\D', '', 'g'); m public.dtu_msisdn;
begin
  if public.dtu_me_role() <> 'ae' then raise exception 'Hanya AE'; end if;
  if length(f) < 6 or length(f) > 20 then raise exception 'Nomor pelanggan FTTH harus 6-20 digit angka'; end if;
  select * into m from public.dtu_msisdn where msisdn = s and ae_id = v_me order by created_at desc limit 1 for update;
  if m.id is null then return jsonb_build_object('ok', false, 'msisdn', s, 'reason', 'Kartu ini bukan milik Anda atau tidak ada di program'); end if;
  if m.status in ('delivered','ga','usage') then return jsonb_build_object('ok', false, 'msisdn', s, 'reason', 'Kartu sudah pernah di-delivery'); end if;
  if m.status <> 'di_ae' then return jsonb_build_object('ok', false, 'msisdn', s, 'reason', 'Status kartu ' || m.status); end if;
  if m.ga_date is not null or coalesce(m.usage,0) > 0 then
    perform public.dtu_flag_ga_card(m.id, 'Terdeteksi saat delivery');
    return jsonb_build_object('ok', false, 'msisdn', s, 'reason', 'Kartu sudah GA sebelum delivery. Kembalikan ke TL.');
  end if;
  if exists (select 1 from public.dtu_msisdn where program_id = m.program_id and ftth_customer_no = f and id <> m.id) then
    return jsonb_build_object('ok', false, 'msisdn', s, 'reason', 'Pelanggan FTTH ini sudah menerima kartu lain'); end if;
  update public.dtu_msisdn set status = 'delivered', ftth_customer_no = f, delivered_at = now(), updated_at = now() where id = m.id;
  perform public.dtu_log_event(array[m.id], 'di_ae', 'delivered', 'FTTH ' || f);
  perform public.dtu_push(array[m.tl_id], 'delivered', 'Delivery baru',
    (select full_name from public.dtu_person where id = v_me) || ': ' || s || ' ke pelanggan FTTH ' || f, '/dtu?tab=tim');
  return jsonb_build_object('ok', true, 'msisdn', s, 'ftth', f);
end $$;

-- ── Upload GA & usage (Admin Circle) ── (temp table di-drop dulu: lihat dtu_04)
create or replace function public.dtu_ga_apply(p_program uuid, p_upload uuid, p_data_date date, p_file_name text, p_rows jsonb, p_final boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_up uuid := p_upload; v_rows int; v_match int; v_ga int; v_use int; v_pre int; r record;
begin
  if not public.dtu_is_circle() then raise exception 'Hanya Admin Circle'; end if;
  if v_up is null then
    insert into public.dtu_ga_upload(program_id, data_date, file_name, uploaded_by) values (p_program, p_data_date, p_file_name, auth.uid()) returning id into v_up;
  end if;
  create temp table _g on commit drop as
  select public.dtu_norm_msisdn(x.msisdn) msisdn, nullif(btrim(x.ga_date),'')::date ga_date, nullif(btrim(x.usage),'')::numeric usage
  from jsonb_to_recordset(p_rows) as x(msisdn text, ga_date text, usage text);
  create temp table _m on commit drop as
  select m.id, m.status old_status, m.tl_id, m.ae_id, m.ga_date old_ga, coalesce(m.usage,0) old_usage, g.ga_date, g.usage
  from public.dtu_msisdn m join (select distinct on (msisdn) * from _g order by msisdn, ga_date desc nulls last) g on g.msisdn = m.msisdn
  where m.program_id = p_program;
  select count(*) into v_rows from _g;
  select count(*) into v_match from _m;
  update public.dtu_msisdn m set ga_date = coalesce(x.ga_date, m.ga_date), usage = coalesce(x.usage, m.usage), ga_updated_at = now(), updated_at = now()
    from _m x where x.id = m.id;
  with t as (update public.dtu_msisdn m set status = case when coalesce(m.usage,0) > 0 then 'usage' when m.ga_date is not null then 'ga' else m.status end
             from _m x where x.id = m.id and m.status in ('delivered','ga') returning m.id, x.old_status, m.status new_status)
  select count(*) filter (where new_status='ga' and old_status='delivered'), count(*) filter (where new_status='usage') into v_ga, v_use from t;
  v_pre := 0;
  for r in select x.id from _m x join public.dtu_msisdn m on m.id = x.id
           where m.status in ('uploaded','verified','bast','di_ae') and (m.ga_date is not null or coalesce(m.usage,0) > 0) and not m.ga_before_delivery loop
    perform public.dtu_flag_ga_card(r.id, 'Terdeteksi dari upload GA');
    v_pre := v_pre + 1;
  end loop;
  update public.dtu_ga_upload set n_rows = n_rows + v_rows, n_matched = n_matched + v_match, n_unmatched = n_unmatched + (v_rows - v_match),
    n_ga = n_ga + coalesce(v_ga,0), n_usage = n_usage + coalesce(v_use,0), n_ga_before_delivery = n_ga_before_delivery + v_pre where id = v_up;
  if p_final then
    for r in select m.ae_id, count(*) filter (where m.ga_updated_at > now() - interval '1 hour' and m.status = 'ga') g,
                    count(*) filter (where m.ga_updated_at > now() - interval '1 hour' and m.status = 'usage') u
             from public.dtu_msisdn m where m.program_id = p_program and m.ae_id is not null and m.ga_updated_at > now() - interval '1 hour'
             group by m.ae_id loop
      perform public.dtu_push(array[r.ae_id], 'ga', 'Update GA & usage', r.g || ' kartu Anda GA, ' || r.u || ' sudah ada usage.', '/dtu?tab=riwayat');
    end loop;
    for r in select m.tl_id, count(*) filter (where m.status = 'ga') g, count(*) filter (where m.status = 'usage') u
             from public.dtu_msisdn m where m.program_id = p_program and m.ga_updated_at > now() - interval '1 hour' group by m.tl_id loop
      perform public.dtu_push(array[r.tl_id], 'ga', 'Update tim: GA & usage', r.g || ' kartu GA, ' || r.u || ' usage dari tim Anda.', '/dtu?tab=tim');
    end loop;
  end if;
  return (select to_jsonb(u) from public.dtu_ga_upload u where id = v_up);
end $$;

-- ── Statistik (RLS berlaku: security invoker) ──
create or replace function public.dtu_stats(p_program uuid, p_group text default 'status')
returns table(k text, k2 text, status text, n bigint) language sql stable as $$
  select case p_group when 'city' then (select city from public.dtu_person where id = m.tl_id)
                      when 'tl' then (select full_name || ' · ' || sales_code from public.dtu_person where id = m.tl_id)
                      when 'ae' then (select full_name from public.dtu_person where id = m.ae_id)
                      when 'mdi' then m.mdi
                      when 'branch' then m.branch else null end as k,
         case p_group when 'ae' then (select full_name from public.dtu_person where id = m.tl_id) else null end as k2,
         m.status, count(*)
  from public.dtu_msisdn m where m.program_id = p_program group by 1,2,3;
$$;

-- ── Pengingat terjadwal ──
create or replace function public.dtu_cron_reminders(p_kind text)
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if p_kind = 'receive' then
    for r in select a.ae_id, a.tl_id, sum(a.qty - (select count(*) from public.dtu_msisdn x where x.allocation_id = a.id)) rem
             from public.dtu_allocation a where a.status = 'open' and a.created_at < now() - interval '24 hours'
             group by a.ae_id, a.tl_id loop
      if r.rem > 0 and not exists (select 1 from public.dtu_notification where person_id = r.ae_id and kind = 'remind_receive' and created_at > now() - interval '20 hours') then
        perform public.dtu_push(array[r.ae_id, r.tl_id], 'remind_receive', 'Kartu belum dikonfirmasi',
          (select full_name from public.dtu_person where id = r.ae_id) || ' masih punya ' || r.rem || ' kartu yang belum discan terima (lewat 1x24 jam).', '/dtu?tab=terima');
        n := n + 1;
      end if;
    end loop;
  elsif p_kind = 'delivery' then
    for r in select ae_id, count(*) c from public.dtu_msisdn where status = 'di_ae' group by ae_id loop
      perform public.dtu_push(array[r.ae_id], 'remind_delivery', 'Batas update delivery 20.00', 'Anda memegang ' || r.c || ' kartu. Update delivery hari ini paling lambat jam 20.00.', '/dtu?tab=delivery');
      n := n + 1;
    end loop;
  elsif p_kind = 'unallocated' then
    for r in select m.tl_id, count(*) c from public.dtu_msisdn m where m.status = 'bast' and m.ae_id is null group by m.tl_id loop
      perform public.dtu_push(array[r.tl_id], 'remind_unallocated', 'Kartu belum dialokasikan', r.c || ' kartu masih di Anda dan belum dialokasikan ke AE.', '/dtu?tab=alokasi');
      n := n + 1;
    end loop;
  end if;
  return n;
end $$;
revoke all on function public.dtu_cron_reminders(text) from public, anon, authenticated;

select cron.schedule('dtu_remind_receive', '0 * * * *', $$select public.dtu_cron_reminders('receive')$$);
select cron.schedule('dtu_remind_delivery', '0 12 * * *', $$select public.dtu_cron_reminders('delivery')$$);
select cron.schedule('dtu_remind_unallocated', '0 2 * * *', $$select public.dtu_cron_reminders('unallocated')$$);
