-- Appliquée au projet Supabase code-explicator le 2026-11-30.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  default_level text not null default 'debutant'
    check (default_level in ('debutant','intermediaire','expert')),
  created_at timestamptz not null default now()
);

create table public.explanations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default 'Sans titre',
  language text not null,
  level text not null default 'debutant'
    check (level in ('debutant','intermediaire','expert')),
  code text not null check (char_length(code) <= 20000),
  summary text,
  lines jsonb not null default '[]'::jsonb,
  tags text[] not null default '{}',
  is_favorite boolean not null default false,
  share_slug text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index explanations_user_created_idx on public.explanations (user_id, created_at desc);
create index explanations_fav_idx on public.explanations (user_id) where is_favorite;

alter table public.profiles enable row level security;
alter table public.explanations enable row level security;

create policy "profil: moi seul" on public.profiles
  for all to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "analyses: mes lignes" on public.explanations
  for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "analyses: lecture publique par lien" on public.explanations
  for select to anon, authenticated
  using (share_slug is not null);

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger explanations_updated_at
  before update on public.explanations
  for each row execute function public.set_updated_at();

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)));
  return new;
end $$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();
