-- Kitty bot: let the server's key (service_role) use the bot's tables.
--
-- Newer Supabase projects don't give new tables to service_role by default,
-- so the first migration's tables were locked to everyone, the server too.
-- This grants the server exactly what it uses; anon and authenticated
-- (the public keys) still get nothing.

grant usage on schema public to service_role;

grant select, insert, update, delete on
  public.bot_chats,
  public.bot_follows,
  public.bot_circles,
  public.bot_messages,
  public.bot_wallets,
  public.bot_updates,
  public.bot_settings,
  public.bot_locks
to service_role;
