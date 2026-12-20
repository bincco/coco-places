-- ============================================================
-- 코코플레이스 (CocoPlace) — Supabase 장소 동기화 스키마
-- Supabase 대시보드 → SQL Editor → New query 에 이 파일 전체를 붙여넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다(idempotent).
-- ============================================================

-- 1) 장소 테이블 — 한 사용자(user_id)가 여러 장소(id)를 가진다. 기본 키는 (user_id, id)
create table if not exists public.places (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  summary text not null default '',
  category text not null default '기타',
  region text not null default '',
  status text not null default 'wish' check (status in ('wish', 'visited')),
  url text not null default '',
  map_url text not null default '',
  image text not null default '',
  lat double precision,
  lng double precision,
  memo text not null default '',
  pin_rotation double precision not null default 0,
  sort_order integer not null default 0,
  created_at text not null,
  updated_at text not null,
  visited_at text,
  primary key (user_id, id)
);

-- 사용자별 정렬 순서 조회용 인덱스
create index if not exists places_user_sort_idx on public.places (user_id, sort_order);

-- 2) 행 수준 보안(RLS) — 자기 행만 읽고 쓸 수 있다
alter table public.places enable row level security;

drop policy if exists "places_select_own" on public.places;
create policy "places_select_own"
  on public.places for select
  using (auth.uid() = user_id);

drop policy if exists "places_insert_own" on public.places;
create policy "places_insert_own"
  on public.places for insert
  with check (auth.uid() = user_id);

drop policy if exists "places_update_own" on public.places;
create policy "places_update_own"
  on public.places for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "places_delete_own" on public.places;
create policy "places_delete_own"
  on public.places for delete
  using (auth.uid() = user_id);

-- 3) 서버 전용(service_role) 테이블 권한
--    Vercel 서버 함수(/api/delete-account)가 회원 탈퇴 때 그 사용자의 장소 행을 지우려면 필요합니다.
--    (RLS 는 service_role 에 적용되지 않지만, 테이블 권한은 따로 있어야 합니다)
grant usage on schema public to service_role;
grant select, insert, update, delete on public.places to service_role;
