-- ============================================================
-- 코코플레이스 (CocoPlace) — Supabase 스키마
--   · public.places        장소 동기화 (개인 장소: room_id is null)
--   · public.rooms         모임별 공유방 (키즈모임 · 반려동물 모임 · 사교모임 …)
--   · public.room_members  공유방 멤버 (방장 owner · 멤버 member)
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
  phone text not null default '',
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

-- 2) 모임별 공유방
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  emoji text not null default '👥',
  invite_code text not null unique,
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists rooms_owner_idx on public.rooms (owner_id);

-- 3) 공유방 멤버
create table if not exists public.room_members (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  display_name text,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index if not exists room_members_user_idx on public.room_members (user_id);

-- 4) places 확장 — 공유방 장소(room_id)와 남긴 사람(author_name).
--    기존 개인 장소는 모두 room_id is null 로 그대로 유지된다.
alter table public.places add column if not exists room_id uuid references public.rooms(id) on delete cascade;
alter table public.places add column if not exists author_name text;
-- 전화번호 (상세 창 tel: 바로 걸기) — 기존 행은 빈 문자열로 채운다.
alter table public.places add column if not exists phone text default '';
update public.places set phone = '' where phone is null;
create index if not exists places_room_sort_idx on public.places (room_id, sort_order) where room_id is not null;

-- 4-1) 5대 기능 확장 — 기존 데이터·RLS 정책은 그대로 두고 컬럼만 안전하게 추가한다.
--   · revisit    : `또 갈래` (다시 가고 싶은 곳) 여부
--   · tags       : 실용 태그 배열 (예: ["아이 동반", "주차 편함"])
--   · visit_logs : 누적 방문 기록 배열 ([{ "id": "...", "date": "2026-12-21", "memo": "...", "photos": ["data:image/webp;..."] }])
alter table public.places add column if not exists revisit boolean not null default false;
alter table public.places add column if not exists tags jsonb not null default '[]'::jsonb;
alter table public.places add column if not exists visit_logs jsonb not null default '[]'::jsonb;
update public.places set revisit = false where revisit is null;
update public.places set tags = '[]'::jsonb where tags is null;
update public.places set visit_logs = '[]'::jsonb where visit_logs is null;

-- 5) 행 수준 보안(RLS) ==================================================

-- 5-1) 공유방 멤버 확인 헬퍼 (security definer — room_members RLS 무한 재귀 방지)
create or replace function public.is_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.room_members m
    where m.room_id = p_room_id
      and m.user_id = auth.uid()
  );
$$;

-- 5-2) rooms — 멤버 또는 방장만 조회, 방장만 생성·수정·삭제
alter table public.rooms enable row level security;

drop policy if exists "rooms_select_member" on public.rooms;
create policy "rooms_select_member"
  on public.rooms for select
  using (owner_id = auth.uid() or public.is_room_member(id));

drop policy if exists "rooms_insert_owner" on public.rooms;
create policy "rooms_insert_owner"
  on public.rooms for insert
  with check (owner_id = auth.uid());

drop policy if exists "rooms_update_owner" on public.rooms;
create policy "rooms_update_owner"
  on public.rooms for update
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "rooms_delete_owner" on public.rooms;
create policy "rooms_delete_owner"
  on public.rooms for delete
  using (owner_id = auth.uid());

-- 5-3) room_members — 같은 방 멤버만 목록 조회, 본인 탈퇴 또는 방장이 삭제
alter table public.room_members enable row level security;

drop policy if exists "room_members_select_member" on public.room_members;
create policy "room_members_select_member"
  on public.room_members for select
  using (user_id = auth.uid() or public.is_room_member(room_id));

drop policy if exists "room_members_delete_self_or_owner" on public.room_members;
create policy "room_members_delete_self_or_owner"
  on public.room_members for delete
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.rooms r
      where r.id = room_members.room_id and r.owner_id = auth.uid()
    )
  );

-- 5-4) places — 기존 4개 정책(본인 행만)을 교체: 개인 장소는 본인만, 공유방 장소는 방 멤버 모두
alter table public.places enable row level security;

drop policy if exists "places_select_own" on public.places;
drop policy if exists "places_insert_own" on public.places;
drop policy if exists "places_update_own" on public.places;
drop policy if exists "places_delete_own" on public.places;

drop policy if exists "places_select_own_or_room" on public.places;
create policy "places_select_own_or_room"
  on public.places for select
  using (
    (room_id is null and user_id = auth.uid())
    or (room_id is not null and public.is_room_member(room_id))
  );

drop policy if exists "places_insert_own_or_room" on public.places;
create policy "places_insert_own_or_room"
  on public.places for insert
  with check (
    user_id = auth.uid()
    and (room_id is null or public.is_room_member(room_id))
  );

drop policy if exists "places_update_own_or_room" on public.places;
create policy "places_update_own_or_room"
  on public.places for update
  using (
    (room_id is null and user_id = auth.uid())
    or (room_id is not null and public.is_room_member(room_id))
  )
  with check (
    (room_id is null and user_id = auth.uid())
    or (room_id is not null and public.is_room_member(room_id))
  );

drop policy if exists "places_delete_own_or_room" on public.places;
create policy "places_delete_own_or_room"
  on public.places for delete
  using (
    (room_id is null and user_id = auth.uid())
    or (
      room_id is not null
      and (
        user_id = auth.uid()
        or exists (
          select 1 from public.rooms r
          where r.id = places.room_id and r.owner_id = auth.uid()
        )
      )
    )
  );

-- 6) RPC 함수 (security definer) ========================================

-- 6-1) 방 만들기 — 8자리 초대 코드 생성 + 방장을 room_members('owner')에 자동 등록
create or replace function public.create_room(p_name text, p_emoji text default '👥')
returns public.rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_emoji text := coalesce(nullif(btrim(coalesce(p_emoji, '')), ''), '👥');
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_room public.rooms;
  v_display text;
begin
  if v_uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if v_name = '' then
    raise exception 'ROOM_NAME_REQUIRED';
  end if;
  if char_length(v_name) > 40 then
    raise exception 'ROOM_NAME_TOO_LONG';
  end if;

  loop
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(v_alphabet, (floor(random() * length(v_alphabet))::int + 1), 1);
    end loop;
    exit when not exists (select 1 from public.rooms r where r.invite_code = v_code);
  end loop;

  insert into public.rooms (name, emoji, invite_code, owner_id)
  values (v_name, v_emoji, v_code, v_uid)
  returning * into v_room;

  select coalesce(
           nullif(btrim(u.raw_user_meta_data->>'name'), ''),
           nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
           nullif(btrim(u.raw_user_meta_data->>'nickname'), ''),
           nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
           '나'
         )
    into v_display
    from auth.users u where u.id = v_uid;

  insert into public.room_members (room_id, user_id, role, display_name)
  values (v_room.id, v_uid, 'owner', coalesce(v_display, '나'))
  on conflict (room_id, user_id) do update set role = 'owner';

  return v_room;
end;
$$;

-- 6-2) 초대 코드로 참여 — 대소문자 무시. 이미 멤버면 그대로 방을 돌려준다
create or replace function public.join_room_by_code(p_code text)
returns public.rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '\s+', '', 'g'));
  v_room public.rooms;
  v_display text;
begin
  if v_uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if v_code = '' then
    raise exception 'INVITE_CODE_REQUIRED';
  end if;

  select * into v_room from public.rooms r where r.invite_code = v_code limit 1;
  if v_room.id is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  select coalesce(
           nullif(btrim(u.raw_user_meta_data->>'name'), ''),
           nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
           nullif(btrim(u.raw_user_meta_data->>'nickname'), ''),
           nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
           '나'
         )
    into v_display
    from auth.users u where u.id = v_uid;

  insert into public.room_members (room_id, user_id, role, display_name)
  values (
    v_room.id,
    v_uid,
    case when v_room.owner_id = v_uid then 'owner' else 'member' end,
    coalesce(v_display, '나')
  )
  on conflict (room_id, user_id) do nothing;

  return v_room;
end;
$$;

-- 7) 권한(GRANT) ========================================================
--    new tables 자동 권한이 꺼진 프로젝트에서도 403 이 나지 않도록 명시한다.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.places to authenticated, service_role;
grant select, insert, update, delete on public.rooms to authenticated, service_role;
grant select, insert, update, delete on public.room_members to authenticated, service_role;

grant execute on function public.is_room_member(uuid) to authenticated, service_role;

revoke all on function public.create_room(text, text) from public;
grant execute on function public.create_room(text, text) to authenticated, service_role;

revoke all on function public.join_room_by_code(text) from public;
grant execute on function public.join_room_by_code(text) to authenticated, service_role;

-- 8) Realtime — 다른 멤버가 올린 공유방 장소를 화면에 바로 반영 (RLS 가 그대로 적용된다)
--    DELETE 이벤트에도 room_id 필터가 동작하도록 replica identity full 로 둔다.
alter table public.places replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'places'
     ) then
    alter publication supabase_realtime add table public.places;
  end if;
end $$;

-- 9) PostgREST 스키마 캐시 새로고침
notify pgrst, 'reload schema';

-- ============================================================
-- 10) 모임원 `여기 갈래?` 투표 (public.place_votes)
--   · 장소 하나에 모임원마다 `want`(가고 싶어요 👍) / `pass`(패스 🤔) 한 표
--   · 같은 사람이 다시 누르면 취소(행 삭제), 반대로 바꾸면 vote 만 UPDATE
-- ============================================================
create table if not exists public.place_votes (
  id uuid primary key default gen_random_uuid(),
  -- public.places.id 는 text(기본 키 (user_id, id)) 라 단일 FK 를 걸 수 없다.
  -- · 삭제 연쇄는 places AFTER DELETE 트리거가 처리한다(아래 place_votes_delete_for_place).
  -- · room_id 는 places.room_id 와 항상 같도록 BEFORE INSERT/UPDATE 트리거가 맞춰 준다.
  place_id text not null,
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  user_name text,
  vote text not null check (vote in ('want', 'pass')),
  updated_at timestamptz not null default now(),
  unique (place_id, user_id)
);

create index if not exists place_votes_room_idx on public.place_votes (room_id);
create index if not exists place_votes_place_idx on public.place_votes (place_id);
create index if not exists place_votes_user_idx on public.place_votes (user_id);

-- 10-1) 투표 행 쓰기 전 — 그 장소가 속한 공유방(room_id)을 채우고, 공유방 장소가 아니면 거부
create or replace function public.place_votes_sync_room()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room uuid;
begin
  select p.room_id into v_room
    from public.places p
   where p.id = new.place_id
   limit 1;
  if v_room is null then
    raise exception 'PLACE_NOT_IN_ROOM';
  end if;
  new.room_id := v_room;
  return new;
end;
$$;

drop trigger if exists place_votes_sync_room on public.place_votes;
create trigger place_votes_sync_room
  before insert or update on public.place_votes
  for each row execute function public.place_votes_sync_room();

-- 10-2) places 행이 지워지면 그 장소 투표도 함께 삭제 (on delete cascade 대체)
create or replace function public.place_votes_delete_for_place()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.place_votes
   where place_id = old.id
     and room_id = old.room_id;
  return old;
end;
$$;

drop trigger if exists place_votes_delete_for_place on public.places;
create trigger place_votes_delete_for_place
  after delete on public.places
  for each row execute function public.place_votes_delete_for_place();

-- 10-3) place_votes RLS — 그 방 멤버만 조회, 본인 표만 쓰기·수정·취소
alter table public.place_votes enable row level security;

drop policy if exists "place_votes_select_member" on public.place_votes;
create policy "place_votes_select_member"
  on public.place_votes for select
  using (public.is_room_member(room_id));

drop policy if exists "place_votes_insert_own" on public.place_votes;
create policy "place_votes_insert_own"
  on public.place_votes for insert
  with check (
    auth.uid() is not null
    and user_id = auth.uid()
    and public.is_room_member(room_id)
  );

drop policy if exists "place_votes_update_own" on public.place_votes;
create policy "place_votes_update_own"
  on public.place_votes for update
  using (auth.uid() is not null and user_id = auth.uid())
  with check (
    auth.uid() is not null
    and user_id = auth.uid()
    and public.is_room_member(room_id)
  );

drop policy if exists "place_votes_delete_own" on public.place_votes;
create policy "place_votes_delete_own"
  on public.place_votes for delete
  using (auth.uid() is not null and user_id = auth.uid());

grant select, insert, update, delete on public.place_votes to authenticated, service_role;
grant execute on function public.place_votes_sync_room() to authenticated, service_role;
grant execute on function public.place_votes_delete_for_place() to authenticated, service_role;

-- 10-4) Realtime — 다른 모임원의 투표를 화면에 바로 반영 (RLS 가 그대로 적용된다)
alter table public.place_votes replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'place_votes'
     ) then
    alter publication supabase_realtime add table public.place_votes;
  end if;
end $$;

-- ============================================================
-- 11) 저장한 곳 `나들이 코스` 묶기 (public.courses)
--   · room_id is null  → 내 개인 코스 (본인만)
--   · room_id is not null → 공유방 코스 (방 멤버 조회·생성·수정, 삭제는 작성자 또는 방장)
--   · stops: [{ place_id, title, region, lat, lng, map_url, memo }] 순서 배열
-- ============================================================
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  room_id uuid null references public.rooms(id) on delete cascade,
  title text not null,
  course_date text null,
  stops jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists courses_user_idx on public.courses (user_id, updated_at desc);
create index if not exists courses_room_idx on public.courses (room_id) where room_id is not null;

alter table public.courses enable row level security;

drop policy if exists "courses_select_own_or_room" on public.courses;
create policy "courses_select_own_or_room"
  on public.courses for select
  using (
    (room_id is null and user_id = auth.uid())
    or (room_id is not null and public.is_room_member(room_id))
  );

drop policy if exists "courses_insert_own_or_room" on public.courses;
create policy "courses_insert_own_or_room"
  on public.courses for insert
  with check (
    auth.uid() is not null
    and user_id = auth.uid()
    and (room_id is null or public.is_room_member(room_id))
  );

drop policy if exists "courses_update_own_or_room" on public.courses;
create policy "courses_update_own_or_room"
  on public.courses for update
  using (
    (room_id is null and user_id = auth.uid())
    or (room_id is not null and public.is_room_member(room_id))
  )
  with check (
    (room_id is null and user_id = auth.uid())
    or (room_id is not null and public.is_room_member(room_id))
  );

drop policy if exists "courses_delete_own_or_owner" on public.courses;
create policy "courses_delete_own_or_owner"
  on public.courses for delete
  using (
    (room_id is null and user_id = auth.uid())
    or (
      room_id is not null
      and (
        user_id = auth.uid()
        or exists (
          select 1 from public.rooms r
          where r.id = courses.room_id and r.owner_id = auth.uid()
        )
      )
    )
  );

grant select, insert, update, delete on public.courses to authenticated, service_role;

-- 13) 공유방 웹 푸시 알림 구독 (2026-12-31)
--   · 브라우저(PWA)의 Push 구독(endpoint·p256dh·auth)을 계정별로 저장한다.
--   · 발송은 /api/push-notify (service_role) 가 같은 방 다른 멤버의 구독을 읽어 web-push + VAPID 로 한다.
--   · 클라이언트는 자기 행만 조회·삭제할 수 있고, 저장은 save_push_subscription RPC 로 한다
--     (같은 기기에서 다른 계정이 로그인해도 endpoint 행을 안전하게 넘겨받도록 SECURITY DEFINER).
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own"
  on public.push_subscriptions for select
  using (auth.uid() = user_id);

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own"
  on public.push_subscriptions for insert
  with check (auth.uid() = user_id);

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own"
  on public.push_subscriptions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own"
  on public.push_subscriptions for delete
  using (auth.uid() = user_id);

create or replace function public.save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'login_required';
  end if;
  if coalesce(trim(p_endpoint), '') = '' or coalesce(trim(p_p256dh), '') = '' or coalesce(trim(p_auth), '') = '' then
    raise exception 'invalid_subscription';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), trim(p_endpoint), trim(p_p256dh), trim(p_auth), nullif(trim(coalesce(p_user_agent, '')), ''))
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        updated_at = now();
end;
$$;

revoke all on function public.save_push_subscription(text, text, text, text) from public;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated, service_role;

grant select, insert, update, delete on public.push_subscriptions to authenticated, service_role;

-- 14) PostgREST 스키마 캐시 새로고침
notify pgrst, 'reload schema';
