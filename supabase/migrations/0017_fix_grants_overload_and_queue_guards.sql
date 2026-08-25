-- no.talk · 0017 — three defects found only by deploying and probing the live DB
--
-- 1. GRANTS. 0016 revoked EXECUTE from `anon`, which did nothing: Postgres
--    grants EXECUTE to PUBLIC by default and anon inherits from PUBLIC. The
--    ACL still read `=X/postgres`. Revoke from PUBLIC, then grant back only
--    what the apps actually call. Verified: anon now gets 42501 at the door.
--
-- 2. A STALE OVERLOAD. 0007 added two parameters to request_ride, creating a
--    SECOND function rather than replacing the first. The old 18-argument
--    version was still callable and silently ignores promo codes, scheduling
--    and multi-stop — a rider could be charged full price on a discounted ride.
--
-- 3. AN UNGUARDED FUNCTION. venue_queue_send_back and venue_queue_call_next
--    were SECURITY DEFINER with no permission check, so any signed-in user
--    could send another chauffeur to the back of the airport rank.

drop function if exists public.request_ride(
  public.ride_mode, double precision, double precision, text, public.ride_tier,
  double precision, double precision, text, boolean, integer, text, boolean,
  boolean, text, text, public.tx_method, integer, integer);

create or replace function public.venue_queue_send_back(p_venue text, p_driver uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff('reassign_ride') then raise exception 'PERMISSION_DENIED'; end if;
  update public.venue_queue set joined_at = now()
   where venue_id = p_venue and driver_id = p_driver;
  perform public.ops_log('queue.send_back', p_venue, p_driver::text);
end $$;

create or replace function public.venue_queue_call_next(p_venue text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare next_driver uuid;
begin
  if not public.is_staff('reassign_ride') then raise exception 'PERMISSION_DENIED'; end if;
  perform public.venue_queue_sweep();
  select driver_id into next_driver from public.venue_queue
   where venue_id = p_venue order by joined_at asc limit 1;
  if next_driver is null then return null; end if;
  delete from public.venue_queue where venue_id = p_venue and driver_id = next_driver;
  perform public.ops_log('queue.call_next', p_venue, next_driver::text);
  return next_driver;
end $$;

do $$
declare f record;
  ours text[] := array[
    'accept_offer','approve_driver_application','ask_to_speak','assert_phone_verified',
    'attach_trip_insurance','book_approval_meeting','check_gps_integrity','complete_ride',
    'decline_driver_application','driver_cancel_ride','driver_compliant','emergency_unmute',
    'enqueue_push','expiring_documents','get_detector_config','guard_profile_columns',
    'handle_new_user','ingest_audio_event','is_admin','is_staff','ltrc_report','mark_arrived',
    'match_voiceprint','ops_dashboard','ops_driver_rankings','ops_live_board','ops_log',
    'ops_refund_ride','ops_resolve_risk','ops_set_surge','ops_suspend_driver','ops_top_places',
    'ops_update_pricing','pass_offer','publish_location','quote_fare','rate_ride','rate_rider',
    'raise_incident_from_event','record_payment_event','redeem_promo','request_payout',
    'request_ride','respond_speak_request','respond_violation','rider_abandon_request',
    'start_monitor_session','start_ride','surge_multiplier_at','sync_phone_verified',
    'tip_driver','topup_wallet','venue_queue_call_next','venue_queue_heartbeat',
    'venue_queue_join','venue_queue_leave','venue_queue_send_back','venue_queue_status',
    'driver_locations_set_cell','auth_buffer','cell_of','recompute_silence_score',
    'finalize_ride_silence','settle_ride','wallet_apply','ensure_wallet','notify',
    'dispatch_offers','activate_due_rides','recompute_surge','resweep_unmatched_rides',
    'recompute_risk_cases','venue_queue_sweep'];
  -- What a signed-in rider, chauffeur or staff member legitimately calls.
  -- Everything absent from this list is a trigger or an internal helper and is
  -- reachable only from inside another function.
  callable text[] := array[
    'request_ride','accept_offer','pass_offer','mark_arrived','start_ride','complete_ride',
    'driver_cancel_ride','rider_abandon_request','quote_fare','topup_wallet','request_payout',
    'tip_driver','rate_ride','rate_rider','redeem_promo','publish_location',
    'book_approval_meeting','start_monitor_session','ingest_audio_event','respond_violation',
    'ask_to_speak','respond_speak_request','emergency_unmute','match_voiceprint',
    'get_detector_config','surge_multiplier_at','venue_queue_join','venue_queue_heartbeat',
    'venue_queue_leave','venue_queue_status','venue_queue_call_next','venue_queue_send_back',
    'is_admin','is_staff','driver_compliant','expiring_documents','ltrc_report',
    'approve_driver_application','decline_driver_application','ops_dashboard',
    'ops_live_board','ops_driver_rankings','ops_top_places','ops_update_pricing',
    'ops_set_surge','ops_suspend_driver','ops_refund_ride','ops_resolve_risk','ops_log'];
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = any(ours)
  loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    if f.proname = any(callable) then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
