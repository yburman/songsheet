-- Songsheet database. Paste all of this into Supabase > SQL Editor and press Run. Safe to run again.

create table if not exists public.songs (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) <= 200),
  artist text not null default '' check (char_length(artist) <= 200),
  youtube_id text check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  chart jsonb not null check (octet_length(chart::text) <= 400000),
  updated_at timestamptz not null default now()
);
create index if not exists songs_by_user on public.songs (user_id, updated_at desc);

-- Each person can only see and change their own songs.
alter table public.songs enable row level security;
revoke all on public.songs from anon, authenticated;
grant select, insert, update, delete on public.songs to authenticated;

drop policy if exists "own songs: read" on public.songs;
drop policy if exists "own songs: add" on public.songs;
drop policy if exists "own songs: change" on public.songs;
drop policy if exists "own songs: remove" on public.songs;
create policy "own songs: read" on public.songs for select to authenticated using (user_id = (select auth.uid()));
create policy "own songs: add" on public.songs for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own songs: change" on public.songs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own songs: remove" on public.songs for delete to authenticated using (user_id = (select auth.uid()));

-- A cap per person keeps the database inside the free plan.
create or replace function public.limit_songs() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.songs where id = new.id)
     and (select count(*) from public.songs where user_id = new.user_id) >= 200 then
    raise exception 'Your library is full (200 songs). Remove one to save another.';
  end if;
  return new;
end $$;
revoke all on function public.limit_songs() from public, anon, authenticated;
drop trigger if exists limit_songs on public.songs;
create trigger limit_songs before insert on public.songs for each row execute function public.limit_songs();

-- Lets a signed-in person delete their own account and, with it, all their songs.
create or replace function public.delete_my_account() returns void language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
