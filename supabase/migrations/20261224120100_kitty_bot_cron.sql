-- Kitty bot: the 30-second tick.
--
-- pg_cron runs a job every 30 seconds; pg_net sends an HTTPS POST to the
-- bot's tick route on the website, with the tick secret (made by the first
-- migration, stored in public.bot_settings) in the X-Kitty-Tick header. The
-- route checks that header against the same row and refuses anything else.
--
-- Re-running this file is safe: cron.schedule with an existing job name
-- replaces that job.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'kitty-bot-tick',
  '30 seconds',
  $$
  select net.http_post(
    url := 'https://kitty-nine-amber.vercel.app/api/bot/tick',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Kitty-Tick', (select value from public.bot_settings where name = 'tick_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);

-- Forget handled Telegram update ids after 3 days.
select cron.schedule(
  'kitty-bot-cleanup',
  '17 3 * * *',
  $$ delete from public.bot_updates where received_at < now() - interval '3 days'; $$
);
