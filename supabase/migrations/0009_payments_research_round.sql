-- no.talk · 0009 THE RESEARCH ROUND — digital-first payments, CliQ payout
-- rail, WhatsApp OTP.
--
-- Drawn from the West Amman market research (2026-07-07):
--   · The #1 rider pain in Amman is the driver's "cash or visa?" phone call.
--     The platform NEVER exposes the payment method to the driver — offers
--     carry no payment field by design (nothing to migrate; enforced by the
--     API surface), and payouts ride Jordan's CliQ instant-payment rail so
--     drivers stop depending on cash liquidity.
--   · Sign-in: WhatsApp OTP over SMS (near-universal in Jordan, instant,
--     ~90% cheaper, resistant to SIM-swap). Configure in Supabase Auth:
--     Phone provider → Twilio Verify → WhatsApp channel. No schema change —
--     auth.users flows are unchanged.

-- CliQ as the payout rail (daily, free) — instant transfers keep their fee.
update public.app_config
   set value = value || '{"payout_rail":"cliq","payout_daily":true}'::jsonb
 where key = 'payments';

alter table public.payout_requests
  add column if not exists cliq_alias text;
