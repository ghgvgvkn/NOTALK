-- no.talk · 0006 EXTRAS — saved places, book-for contacts, playlists,
-- trusted contacts, silent help chat, ratings (driving + silence), realtime.

create table public.saved_places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  label text not null,
  address text,
  location geography(point,4326) not null,
  created_at timestamptz not null default now()
);
alter table public.saved_places enable row level security;
create policy "saved places: own" on public.saved_places
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- People you book rides for ("Mom", "Sara") — they get a tracking link by SMS.
create table public.ride_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  phone text not null,
  created_at timestamptz not null default now()
);
alter table public.ride_contacts enable row level security;
create policy "ride contacts: own" on public.ride_contacts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Saved playlist links (connected Spotify once in Settings, or pasted links).
create table public.playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  label text not null,
  url text not null,
  provider text not null default 'spotify'
    check (provider in ('spotify','anghami','youtube','other')),
  created_at timestamptz not null default now()
);
alter table public.playlists enable row level security;
create policy "playlists: own" on public.playlists
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table public.trusted_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  phone text not null,
  auto_share boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.trusted_contacts enable row level security;
create policy "trusted contacts: own" on public.trusted_contacts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─── silent help chat (24/7 support; voice only for emergencies) ──────────
create table public.help_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null,
  ride_id uuid references public.rides(id) on delete set null,
  status text not null default 'open' check (status in ('open','closed')),
  created_at timestamptz not null default now()
);
alter table public.help_threads enable row level security;
create policy "help threads: own or admin" on public.help_threads
  for select using (auth.uid() = user_id or public.is_admin());
create policy "help threads: open own" on public.help_threads
  for insert with check (auth.uid() = user_id);

create table public.help_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.help_threads(id) on delete cascade,
  sender_id uuid not null references public.profiles(id),
  body text not null,
  created_at timestamptz not null default now()
);
alter table public.help_messages enable row level security;
create policy "help messages: thread participants" on public.help_messages
  for select using (
    public.is_admin() or exists (
      select 1 from public.help_threads t
       where t.id = thread_id and t.user_id = auth.uid())
  );
create policy "help messages: post to own thread" on public.help_messages
  for insert with check (
    sender_id = auth.uid() and (
      public.is_admin() or exists (
        select 1 from public.help_threads t
         where t.id = thread_id and t.user_id = auth.uid()))
  );

-- ─── ratings: the driving and the silence, separately ─────────────────────
create table public.ride_ratings (
  ride_id uuid primary key references public.rides(id) on delete cascade,
  rider_id uuid not null references public.profiles(id),
  driver_id uuid not null references public.drivers(user_id),
  driving smallint not null check (driving between 1 and 5),
  silence smallint not null check (silence between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);
alter table public.ride_ratings enable row level security;
create policy "ratings: rider reads own" on public.ride_ratings
  for select using (auth.uid() = rider_id or auth.uid() = driver_id);

create or replace function public.rate_ride(
  p_ride uuid, p_driving int, p_silence int, p_comment text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from public.rides
   where id = p_ride and rider_id = auth.uid() and status = 'completed';
  if r is null then raise exception 'RIDE_NOT_RATEABLE'; end if;
  insert into public.ride_ratings (ride_id, rider_id, driver_id, driving, silence, comment)
  values (p_ride, auth.uid(), r.driver_id, p_driving, p_silence, p_comment)
  on conflict (ride_id) do update
    set driving = excluded.driving, silence = excluded.silence, comment = excluded.comment;
  update public.drivers d
     set rating_driving = sub.avg_driving, rating_silence = sub.avg_silence
    from (select driver_id, round(avg(driving),2) as avg_driving,
                 round(avg(silence),2) as avg_silence
            from public.ride_ratings where driver_id = r.driver_id group by driver_id) sub
   where d.user_id = sub.driver_id;
end $$;

-- ─── realtime: what the apps subscribe to ─────────────────────────────────
alter publication supabase_realtime add table public.ride_offers;
alter publication supabase_realtime add table public.rides;
alter publication supabase_realtime add table public.notifications;
alter publication supabase_realtime add table public.driver_locations;
alter publication supabase_realtime add table public.help_messages;
