-- no.talk · 0016 HARDENING — found by the linter after the first real deploy
--
-- 1. Anonymous callers could execute 60 of our SECURITY DEFINER functions.
--    Every one checks auth.uid() and would have failed — but a function an
--    attacker can call is a function an attacker can probe, and error messages
--    are information. None of these are meant for anon: sign-up and sign-in go
--    through Supabase Auth, not through these.
--
-- 2. Three functions were missing `set search_path`. On a SECURITY DEFINER
--    function that is a privilege-escalation route — the caller can point the
--    search_path at their own schema and shadow a function we call.

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
        'accept_offer','approve_driver_application','ask_to_speak','assert_phone_verified',
        'attach_trip_insurance','book_approval_meeting','check_gps_integrity','complete_ride',
        'decline_driver_application','driver_cancel_ride','driver_compliant','emergency_unmute',
        'enqueue_push','expiring_documents','get_detector_config','guard_profile_columns',
        'handle_new_user','ingest_audio_event','is_admin','is_staff','ltrc_report','mark_arrived',
        'match_voiceprint','ops_driver_rankings','ops_live_board','ops_log','ops_refund_ride',
        'ops_resolve_risk','ops_set_surge','ops_suspend_driver','ops_top_places',
        'ops_update_pricing','pass_offer','publish_location','quote_fare',
        'raise_incident_from_event','rate_ride','rate_rider','record_payment_event','redeem_promo',
        'request_payout','request_ride','respond_speak_request','respond_violation',
        'rider_abandon_request','start_monitor_session','start_ride','surge_multiplier_at',
        'sync_phone_verified','tip_driver','topup_wallet','venue_queue_call_next',
        'venue_queue_heartbeat','venue_queue_join','venue_queue_leave','venue_queue_send_back',
        'venue_queue_status','driver_locations_set_cell','auth_buffer','cell_of',
        'recompute_silence_score','finalize_ride_silence','settle_ride','wallet_apply',
        'ensure_wallet','notify','dispatch_offers','activate_due_rides','recompute_surge',
        'resweep_unmatched_rides','recompute_risk_cases','venue_queue_sweep','ops_dashboard'
       )
  loop
    execute format('revoke execute on function %s from anon', f.sig);
  end loop;
end $$;

alter function public.auth_buffer() set search_path = public;
alter function public.cell_of(geography, int) set search_path = public;
alter function public.driver_locations_set_cell() set search_path = public;
