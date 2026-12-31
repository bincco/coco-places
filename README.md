# 📍 코코플레이스 (CocoPlace)

쇼핑몰 진열대 스타일의 **모아보기**(`/`)와 **포토맵**(`/map`)으로 가고 싶은 곳·다녀온 곳을 모아 관리하는 Vite + React + TypeScript 웹앱입니다.
StackBlitz에서 바로 열어 실행·테스트할 수 있도록 구성했습니다.

## ✨ 주요 기능

- **모아보기 (`/`)**
  - **초미니멀 상단 정리**: 히어로 인사말과 항상 펼쳐져 있던 검색줄을 빼고, 장소 수 줄을 **`6곳` + `[🔍] [🎛️] [⊞ ☰ ▦]` 한 줄**로 압축했습니다. 390px·360px 모바일에서도 좌측은 `6곳`(필터·검색 중이면 `· 전체 N곳`)으로 짧게 유지해 절대 2줄로 꺾이지 않습니다. 검색 입력칸(`🔍 장소명·메모 검색` + 지우기 `✕`)과 필터 패널(상태 탭 `전체`/`가볼 곳`/`다녀온 곳`·지역·카테고리 `<select>`·`📍 가까운 순`·`↺ 초기화`)은 기본으로 접혀 있습니다.
    - **`🔍` 검색 버튼**: 누르면 바로 아래에 검색 입력칸이 스르륵 펼쳐지고 자동 포커스됩니다. 검색어가 있으면 패널을 접어도 `🔍` 버튼 오른쪽 위 코랄 점으로 검색 중임을 표시하고, 다시 열면 검색어가 그대로 남아 있으며 `✕`로 지울 수 있습니다(`Esc`는 검색어를 유지한 채 패널만 접음).
    - **`🎛️` 필터 버튼**: 누르면 필터 패널이 부드럽게 펼쳐졌다 다시 누르면 접힙니다. 활성 필터/정렬이 있으면 버튼 오른쪽 위 코랄 배지(`1`, `2`…)로 개수를 표시합니다. 모바일 하단 탭바의 `가볼 곳`은 패널을 열지 않아도 바로 `가볼 곳` 필터로 적용됩니다.
  - **보기 전환 스위치 (아이콘 전용 `⊞` 카드 · `☰` 리스트 · `▦` 앨범)** — 장소 수 줄 오른쪽, `🔍`·`🎛️` 버튼 바로 오른쪽에 나란히 붙습니다. 글자 없이 아이콘만 표시하고 `aria-label`·`title`(`카드 보기`·`리스트 보기`·`앨범 보기`)로 접근성과 툴팁을 유지합니다. 마지막으로 고른 보기 방식이 `localStorage`(`coco_place_view_v1`)에 저장되어 새로고침 후에도 유지됩니다(기본값 `카드`).
    - `카드`: 폴라로이드 스타일 카드 그리드(모바일 2열 → 데스크톱 3~4열, 기본 보기). 카드 하단은 `인스타 ↗`/`링크 없음` 링크 버튼만 있고, 사진·제목·요약 영역을 누르면 상세 보기 모달이 열립니다.
    - `리스트`: 다이어리/키즈노트 스타일 고밀도 목록 — 왼쪽은 가볼 곳/다녀온 곳 색상 핀 점 + 지역명(누르면 지도 4종 선택 팝업), 가운데는 장소명 1줄 + 요약(메모) 2줄 + 카테고리·링크, 오른쪽은 68~76px 정사각 썸네일. 한 화면에 5~6곳이 보입니다. 가운데나 썸네일을 누르면 상세 보기 모달이 열립니다. 썸네일 오른쪽 위의 24px 컴팩트 원형 체크 버튼을 누르면 바로 다녀온 곳을 토글합니다(모달은 열리지 않음).
    - `앨범`: 인스타 피드/갤러리 스타일 정사각 타일 — 모바일 3열, 데스크톱 4~5열. 사진 아래 그라데이션 위에 장소명 1줄, 왼쪽 위에 상태 점 + 지역 배지를 작게 표시합니다. 타일을 누르면 상세 보기 모달이 열립니다. 오른쪽 위 모서리의 원형 체크 버튼을 누르면 바로 다녀온 곳을 토글합니다.
  - **탭 동작 통일(카드·리스트·앨범 공통)**: 어느 보기에서든 장소를 누르면 입력 폼이 없는 읽기 전용 **상세 보기 모달**이 열리고, `✏️ 수정`은 그 안에서만 누릅니다(편집 모드 중에는 열리지 않음). `✓` 체크·`📍 지역`·링크 버튼은 각자 따로 동작합니다.
  - **정렬 규칙(세 보기 공통)**: 새로고침·앱 첫 로드·탭/필터/보기 전환·모달 저장 시 `가볼 곳`은 위, `다녀온 곳`은 아래로 정리됩니다(각 그룹 안의 사용자 지정 순서는 그대로). 반면 사진 위 원형 `✓` 토글은 카드가 그 자리에서 상태만 바뀌고 **위치를 유지**하므로, 실수로 눌러도 카드가 도망가지 않고 한 번 더 눌러 바로 해제할 수 있습니다. 이 순서는 `localStorage`에도 그대로 저장됩니다.
  - **📍 가까운 순 토글 + 거리 배지(카드·리스트·앨범 공통)**: 필터 줄의 `📍 가까운 순` 칩을 누르면 브라우저 현재 위치(`navigator.geolocation`)를 한 번 받아 Haversine 직선 거리로 정렬합니다. 기본 OFF(내 순서) → ON 이면 `가볼 곳 위 / 다녀온 곳 아래` 그룹 안에서 가까운 순(좌표 없는 장소는 그룹 맨 뒤)으로 보여 주고, 좌표가 있는 곳에는 `📍 350m` · `📍 1.4km` 거리 배지가 붙습니다. 위치 권한 거부·실패 시 한국어 토스트 안내 후 토글은 자동으로 꺼집니다. 가까운 순이 켜져 있는 동안에는 순서 드래그가 꺼지고(꾹 누르면 “가까운 순 정렬 중에는 순서 변경이 꺼져 있어요” 안내, ✕ 삭제는 가능), 필터 줄은 모바일에서도 칩이 잘리지 않게 줄바꿈됩니다.
  - 모바일 2열 → 데스크톱 3~4열 반응형 카드 그리드
  - 4:3 대표 이미지(로드 실패 시 카테고리별 인라인 SVG 자동 대체)
  - **사진 오른쪽 위 원형 `✓` 체크 버튼(세 보기 공통)**: 누르면 바로 `다녀온 곳`을 토글합니다(`visited_at`에 방문 시각 기록, `aria-pressed`·`aria-label`·`title` 제공). 토글 순간에는 목록 순서를 바꾸지 않아 카드가 제자리에서 색·상태만 바뀝니다. 다녀온 곳이면 초록 채움 + 흰 체크, 가볼 곳이면 반투명 어두운 원 + 흰 테두리 + 흐린 체크. 편집 모드에서는 숨겨집니다.
  - **✓ 체크 토스트 `[✏️ 한줄평]` 버튼**: `가볼 곳 → 다녀온 곳`으로 체크할 때만 하단 토스트에 `✓ 다녀온 곳으로 체크했어요` + `✏️ 한줄평` 버튼이 4.5초 동안 함께 뜹니다. 버튼을 누르면 토스트가 닫히고 작고 가벼운 한줄평 입력 팝업(`「{장소명}」 어땠나요?`, placeholder `예: 아기의자 있고 크림파스타가 맛있었어요`)이 열립니다. 기존 `memo`가 있으면 기본값으로 채워 두어 실수로 날리지 않으며, `저장`을 누르면 해당 장소의 `memo`·`updated_at`이 갱신되고 `한줄평을 남겼어요` 토스트가 표시된 뒤 상세 보기 `📝 내 메모`에 그대로 나타납니다(`취소`·`Esc`·배경 클릭으로 닫힘). 체크 해제(`다녀온 곳 → 가볼 곳`) 때는 일반 토스트만 뜹니다.
  - **상단 바·우측 하단 플로팅 `+` 버튼**: 상단 바에는 `📍 코코플레이스 {개수}`와 `모아보기 · 포토맵` 탭만 남기고, 장소 담기는 화면 우측 하단의 동그란 **`+` 버튼**(56px, `right: 20px`, `bottom: 20px + 안전영역`, `aria-label`·`title`=`장소 담기`)으로 옮겼습니다. 누르면 `+ 장소 담기` 등록 모달이 열립니다. 꾹 누르기 편집 모드·모든 모달(등록/수정·상세 보기·한줄평 팝업·AI 설정)·포토맵 미리보기 카드가 열려 있으면 숨고, 토스트는 `+` 버튼 위쪽(`bottom: 88px + 안전영역`)에 떠서 겹치지 않습니다.
  - **상단 계정/동기화 버튼 (Supabase 환경변수가 설정됐을 때만)**: 상단 바 오른쪽 `⚙️` 설정 버튼 옆에 작은 알약 버튼이 붙습니다. 비로그인이면 **`로그인`** 버튼(누르면 로그인 모달), 로그인 상태면 유저 아바타/이니셜 + **`동기화 중` / `클라우드 연결됨`**(실패 시 `동기화 오류`) 표시 + 클릭 시 계정 메뉴(**🔄 지금 다시 동기화** · **🔑 비밀번호 변경** · **로그아웃** · 빨간 경고 스타일 **⚠️ 회원 탈퇴** — 계정 관련 기능 중심). `VITE_SUPABASE_URL`·`VITE_SUPABASE_ANON_KEY`가 비어 있으면 버튼 자체가 보이지 않고 기존 `localStorage` 전용 모드로 똑같이 동작합니다.
  - **상단 우측 `⚙️` 설정 창 (`src/components/SettingsModal.tsx`)**: 헤더의 `⚙️` 버튼을 누르면 바텀시트/중앙 모달이 열려 ① **화면 모드**(`기기 설정`·`라이트`·`다크` 3단 전환, `coco_place_theme_v1` 저장) ② **📲 아이폰 단축어** — iCloud 단축어「📍 코코플레이스 담기」 원클릭 추가 버튼(`https://www.icloud.com/shortcuts/daf1b5bbf0cb4d2a982bbd8b5275c408`) ③ **🔑 AI · 지도 검색 설정** — 카카오·네이버 장소·주소·사진 검색은 기본 제공 안내 + `🔑 AI 설정 열기`(기존 `ApiKeyModal`, 키 설정 여부 배지) ④ **📄 개인정보처리방침 · 📜 이용약관**(`LegalModal`)이 한눈에 정리됩니다. 모바일 헤더는 `[⚙️] + [로그인/계정]`으로 간결하게 유지하고(해/달 빠른 전환 🌙 은 데스크톱 헤더에만 표시), 420px 이하에서는 로그인 계정 버튼이 아바타 + `●` 상태 점만 보여 줍니다. 하단 `내 정보` 시트는 기존 연결 그대로입니다.
  - **로그인 모달 (`src/components/LoginModal.tsx`)**: `로그인` 버튼을 누르면 중앙/바텀시트 모달(스크롤 잠금 · 아래로 쓸어내려 닫기)이 열립니다. **이메일·비밀번호**(`signInWithPassword`) 로그인과 **새 계정 만들기**(`signUp`, 비밀번호 6자 이상·비밀번호 확인), 비밀번호를 잊었을 때의 **`비밀번호를 잊으셨나요?`**(`resetPasswordForEmail`, `redirectTo = origin + '/'`)가 있습니다. 하단에는 **개인정보처리방침** · **이용약관** 링크가 있습니다. Supabase 대시보드 `Confirm email` 이 꺼져 있으면 가입 즉시 세션이 생겨 바로 로그인·클라우드 동기화가 이어지고, 켜져 있으면 가입 확인 메일 안내를 보여 줍니다.
  - **비밀번호 변경 · 찾기 (`ChangePasswordModal`)**: 로그인 상태에서 계정 메뉴의 **🔑 비밀번호 변경** → 새 비밀번호(6자 이상)·확인 입력 → `supabase.auth.updateUser({ password })`. 비밀번호 찾기 메일의 링크를 누르면 앱(`/`)으로 돌아오는데, App 의 `onAuthStateChange` 가 `PASSWORD_RECOVERY` 이벤트를 받아 **새 비밀번호 설정 모달**을 자동으로 열어 같은 모달에서 새 비밀번호를 저장합니다.
  - **회원 탈퇴 (`DeleteAccountModal` + `/api/delete-account`)**: 계정 메뉴의 빨간 **⚠️ 회원 탈퇴** → 확인 모달(“저장된 클라우드 장소와 계정이 모두 삭제되며 복구할 수 없어요. 정말 탈퇴할까요?”) → 확인 시 `POST /api/delete-account`(`Authorization: Bearer <access_token>`). 서버 함수가 `getUser(token)` 으로 본인을 확인한 뒤 `public.places` 의 내 장소를 지우고 `auth.admin.deleteUser` 로 계정을 완전히 삭제합니다. 성공하면 이 기기의 로컬 세션을 정리하고 `회원 탈퇴가 완료되었어요.` 토스트를 띄웁니다(기기의 로컬 장소는 남음).
  - **개인정보처리방침 · 이용약관 (`src/components/LegalModal.tsx`)**: 로그인 모달 하단과 `⚙️` 설정 창·내 정보 시트에서 언제든 열리는 탭 모달(스크롤 잠금 · 아래로 쓸어내려 닫기). 수집 항목(이메일, 저장한 장소·메모·사진 URL), 보관·처리 위탁(Supabase·Vercel), AI 자동 채우기·카카오/네이버 검색 시 외부 전송, 회원 탈퇴 시 즉시 파기, 문의처(앱 내 문의처 추후 등록 예정)를 실제 동작대로 적었습니다.
  - 지역·카테고리 태그, 제목, 요약, 도메인별 링크 버튼(`인스타 ↗`·`블로그 ↗`·`유튜브 ↗`·`바로가기 ↗`, 링크가 없으면 `링크 없음`) — 카드 겉면에서 `✏️ 수정` 버튼은 뺐습니다.
  - **📍 지역 태그**를 누르면 지도 선택 팝업(4종)이 열립니다: **카카오맵**(저장된 `map_url` 우선, 없으면 좌표 또는 장소명 검색) · **네이버지도** · **티맵**(모바일 앱 전용 딥링크) · **구글지도**
- **모달 공통 동작 — iOS Safari 뒷페이지 스크롤 잠금 · 아래로 쓸어내려 닫기 · 가상 키보드 대응**
  - 모달(장소 담기·수정, 상세 보기, 한줄평 팝업, AI 설정, 로그인, 약관, 비밀번호, 탈퇴 확인)이 하나라도 열려 있는 동안 `src/lib/scrollLock.ts`가 `body`를 `position: fixed; top: -${scrollY}px; left: 0; right: 0; width: 100%;`로 고정합니다(참조 카운트라 상세 → 수정 전환, AI 설정 겹침처럼 모달이 이어져도 스크롤 위치가 튀지 않음). 모두 닫히면 원래 `scrollY`로 복원합니다.
  - **iOS 가상 키보드 대응 (`src/lib/useVisualViewportFit.ts`)**: 모달이 열려 있는 동안에만 `window.visualViewport` 의 `resize`·`scroll` 를 감지해 보이는 영역(키보드 위)을 `--modal-vv-height`·`--modal-vv-top` CSS 변수와 `html.modal-keyboard-open` 클래스로 반영합니다. `.modal-backdrop` 이 그 영역에 맞춰지고 `.modal-sheet` 는 키보드 위에서만 스크롤되며, 입력칸에 포커스가 가면 키보드가 올라온 뒤 `scrollIntoView({ block: 'center', behavior: 'smooth' })` 로 입력칸이 가운데 보이게 합니다. 모달이 닫히면 변수를 지워 일반 화면·데스크톱에는 영향이 없습니다.
  - `.modal-backdrop`·`.modal-sheet`·`.modal-body`·`.detail-body`에 `overscroll-behavior: contain; -webkit-overflow-scrolling: touch;`를 두고, 헤더·그랩 핸들·배경 위 `touchmove`는 뒷페이지 스크롤을 막습니다(5px 이내 미세 움직임·버튼 탭·입력칸 조작은 그대로 유지).
  - 각 모달 상단 헤더 위에 iOS 시트 느낌의 작은 **그랩 핸들 막대**(`.sheet-handle`, 36×4px 연한 회색)가 있습니다. 헤더·그랩 핸들(또는 본문 `scrollTop === 0`)을 아래로 끌면 시트가 손가락을 따라 `translateY(dy)`로 내려오고, 손을 뗐을 때 **`dy >= 85px` 또는 아래 방향 속도 `vy > 0.45px/ms`**면 아래로 슬라이드 아웃되며 닫힙니다. 기준 미만(예: 30px)이면 `transition: transform 0.22s ease`로 `translateY(0)`에 제자리 복귀합니다.
  - 본문이 이미 아래로 스크롤된 상태(`scrollTop > 0`)에서는 드래그해도 시트가 내려오지 않고 보통처럼 내용 스크롤이 먼저 동작합니다. `input`·`textarea`·`select` 위 터치는 시트 제스처로 가로채지 않습니다.
- **상세 보기 모달 (읽기 전용)**
  - 검색·캡처 바, URL 입력칸, 파일 선택 등 입력 폼이 전혀 없는 깔끔한 창입니다.
  - 헤더: 왼쪽 `📍 장소 제목`, 오른쪽 위 `✏️ 수정` + 닫기 `✕` 버튼. `✏️ 수정`을 누르면 상세 창이 닫히며 기존 장소 수정 모달(`✏️ 장소 수정 · 메모`, 입력 폼)로 전환됩니다.
  - 본문: 16:10 대표 이미지(`no-referrer`)와 오른쪽 위 원형 `✓` 체크(가볼 곳 ↔ 다녀온 곳 토글), `📍 지역 ▾`(지도 4종 팝업) + 카테고리 배지 + 방문일(다녀온 곳일 때), 큰 장소명, 말줄임 없는 요약 전문, 메모가 있으면 `📝 내 메모` 박스.
  - 하단: 도메인별 링크 버튼(`인스타 ↗`·`블로그 ↗`·`유튜브 ↗`·`바로가기 ↗`), 링크가 없으면 `닫기` 버튼. `Esc`·배경 클릭으로 닫히며 지도 선택 팝업이 열려 있으면 팝업부터 닫힙니다.
  - **꾹 누르기 편집 모드(약 0.5초)**: `카드`·`리스트`·`앨범` 세 가지 보기 모두에서 진입할 수 있고, 장소 타일이 아이폰 홈 화면처럼 살짝 흔들리며 왼쪽 위에 빨간 `✕` 버튼이 나타납니다.
    - **전체 보기**에서 장소를 드래그하면 다른 장소 자리로 부드럽게 이동하며 순서가 바뀌고, 바뀐 순서는 `localStorage`에 자동 저장됩니다(새로고침 후에도 유지). 드래그 중인 타일은 확대·그림자로 떠 보이고, 자리가 바뀌는 타일은 전환 애니메이션으로 움직입니다. 순서 교환은 화면에 보이는 현재 순서 그대로(상태와 무관하게) 자유롭게 할 수 있고, 새로고침하거나 탭·필터·보기를 전환하면 다시 `가볼 곳 위 · 다녀온 곳 아래`로 정리됩니다. 가로 흔들림(±18px) 제한은 실제 1열일 때(리스트 보기)만 적용되어, 3열 앨범 보기에서는 옆 열로도 자연스럽게 끌 수 있습니다.
    - `✕`를 누르면 바로 지우지 않고 타일 위에 `「제목」 삭제할까요?` + `취소` / `삭제` 확인 창이 뜹니다. `삭제`를 누르면 삭제 후 토스트가 표시됩니다.
    - 필터·검색이 켜져 있으면 `✕` 삭제만 활성화되고 `순서 변경은 전체 보기에서 가능해요` 안내와 `전체 보기로` 버튼이 표시됩니다.
    - 상단 편집 바의 `완료` 버튼 또는 `Esc` 키로 편집 모드를 종료합니다. 편집 중에는 사진 위 원형 체크 버튼이 숨겨지고 장소 내부 링크·버튼이 비활성화되어 `✕`와 드래그만 동작합니다.
- **포토맵 (`/map`)**
  - **카카오맵(Kakao Maps JS SDK)** 기반 지도 — Vercel 환경변수 `VITE_KAKAO_JS_KEY`(카카오 JavaScript 키)가 있으면 `dapi.kakao.com/v2/maps/sdk.js?appkey=…&autoload=false` 를 동적으로 불러와 카카오맵으로 그리고, 키가 없거나 SDK 로드 실패·타임아웃·해외 좌표만 있을 때는 기존 **Leaflet + CARTO** 지도로 안전하게 폴백합니다(빈 화면 없음).
  - 카카오 `CustomOverlay` 로 기존 폴라로이드 사진 핀(`.cp-polaroid`)과 축소 시 작은 핀(`.cp-compact-pin`)을 그대로 구현 (카카오 레벨 `<= 7` 이면 폴라로이드, `> 7` 이면 작은 핀 — Leaflet 줌 13 기준과 동일)
  - `pin_rotation`(-5~5°)이 적용된 커스텀 HTML 폴라로이드 사진 핀
  - `다녀온 곳(폴라로이드)` / `가볼 곳 함께` 전환 토글, 지역 필터 칩
  - 나들이 코스 동선: 카카오 `Polyline`(코랄 점선 — SDK 실측상 `strokeStyle: 'dashed'` 가 둥근 점선) + 숫자 핀(1, 2, 3…) `CustomOverlay`, 코스 전체에 맞춰 자동 확대
  - 다크 모드에서는 카카오맵 타일 이미지에만 다크 필터를 적용하고 핀·코스 동선은 원래 색 유지
  - `📌 위치 미지정 N` 서랍 → `위치 찍기` → 지도 클릭으로 `lat`/`lng` 배치·재배치 (카카오맵은 `click` 이벤트의 `latLng` 사용)
  - 핀 클릭 시 미리보기 카드(📍 지역 지도 선택 팝업/도메인별 링크 버튼/수정/위치 다시 찍기), 지도 빈 곳을 누르면 미리보기 카드가 닫힘
  - 확대·축소 버튼은 카카오맵일 때 왼쪽 아래 `.kakao-zoom-control`, Leaflet일 때 Leaflet 기본 컨트롤을 사용
- **장소 담기·수정 모달**
  - **통합 검색·등록 바(모달 맨 위)**: 입력칸 하나에 장소명·도로명/지번 주소(예: `성주순환로1길 8-3`), 링크(`https://…`), 장소 정보 JSON을 입력·붙여넣고 오른쪽 아이콘 버튼으로 실행합니다.
    - **🔍 찾기 아이콘**(또는 Enter): 입력 내용을 자동 판별해 ① JSON(`{…}`)이면 빈 칸 채우기, ② `http://`·`https://` 링크면 링크 정보 불러오기(인스타·블로그·일반 웹 링크는 `SNS · 홈페이지 링크` 칸에, 지도 도메인 링크는 `지도 링크` 칸에 반영), ③ 그 외 장소명·주소면 통합 검색(`/api/kakao-place`)을 실행합니다. 입력칸이 비어 있으면 아래 `장소명`·`지역` 값으로 검색합니다.
    - **📷 카메라 아이콘**: 사진·캡처 파일을 고르면 바 아래에 썸네일과 `✨ 자동 채우기` 버튼이 나타납니다. 입력칸(또는 모달)에서 이미지를 `Ctrl+V`로 붙여넣어도 같은 캡처 미리보기로 받습니다.
    - **📋 붙여넣기 & 채우기 + URL 붙여넣기 자동 채우기**: 입력칸 옆 `📋 붙여넣기 & 채우기` 버튼은 `navigator.clipboard.readText()`로 클립보드의 텍스트/URL을 입력칸에 넣고, URL이면 자동으로 링크 정보를 채웁니다(권한 거부 시 “직접 길게 눌러 붙여넣기 해 주세요” 토스트). 입력칸에 `http(s)://` URL을 직접 붙여넣기(`onPaste`)해도 잠깐 뒤 자동으로 링크 정보를 채웁니다.
    - **📲 아이폰 공유 단축어(`?add_url=`)**: `https://coco-places.vercel.app/?add_url=<인코딩된 링크>` 로 앱에 들어오면 `+ 장소 담기` 모달이 자동으로 열리고 입력칸에 링크가 들어가며 자동 채우기까지 실행됩니다. 처리 직후 `history.replaceState`로 주소창에서 `add_url` 파라미터만 지워 새로고침 시 중복 실행을 막습니다(`?url=` 별칭도 지원). `내 정보` 시트와 `⚙️` 설정 창에 iCloud 단축어「📍 코코플레이스 담기」(`https://www.icloud.com/shortcuts/daf1b5bbf0cb4d2a982bbd8b5275c408`)를 버튼 한 번으로 추가하는 `📲 아이폰 단축어 바로 추가` 버튼이 있습니다.
    - **무료 본문 자동 추출(`?add_text=` 포함)**: 입력칸(textarea, 최대 3줄 자동 높이)에 인스타·블로그 본문을 붙여넣거나 `https://coco-places.vercel.app/?add_text=<인코딩된 본문>`으로 들어오면, AI 키 없이도 `src/lib/textPlaceParser.ts` 규칙 파서가 장소명(🏷️·📍·상호/장소 라벨·주소 앞줄)·한국 도로명/지번 주소·운영시간/휴무/주차 메모·전화번호·카테고리를 뽑고, 그 값으로 `/api/kakao-place`를 자동 검색해 좌표·도로명 주소·전화번호·카테고리·지도 링크·홈페이지를 채웁니다.
    - **무료 캡처 글자 인식(OCR)**: AI 키가 없으면 📷·Ctrl+V 캡처 선택 시 브라우저에서 Tesseract.js(`kor`, 약 1.6MB 모델 — 필요할 때만 lazy-load, IndexedDB 캐시)로 글자를 읽어(다크 모드 캡처는 자동 색 반전) 같은 자유 텍스트 파서 → 카카오 검색으로 자동 채웁니다. AI 키가 있으면 기존 Gemini/OpenAI 자동 채우기를 그대로 씁니다.
    - **🤖 안드로이드(갤럭시) 이미지 공유(`share_target`)**: `public/manifest.webmanifest`의 `share_target`은 `POST /share-target`(`multipart/form-data`, 파일 필드 `images`, `accept: image/* · .png · .jpg · .jpeg · .webp · .heic`)이라, 갤러리·캡처 이미지를 공유 시트에서 코코플레이스로 보내면 `public/sw.js`가 그 이미지만 `caches.open('coco-share-target-v1')`의 `/__shared-image__`에 Content-Type·파일명과 함께 넣어 두고 `/?shared_image=1`로 303 리다이렉트합니다. 앱(`src/lib/shareTarget.ts`)은 파라미터를 지우고 캐시에서 `File`을 꺼내(바로 삭제) `PlaceModal`을 열어 무료 OCR(또는 AI 키가 있으면 AI 추출) → 파싱 → 카카오 검색을 즉시 시작합니다. 이미지 없이 링크·텍스트만 오면 기존처럼 `/?title=…&text=…&url=…`로 보내 안드로이드 링크·텍스트 공유가 그대로 동작합니다. 그 밖의 GET·`/api/*` 요청은 서비스 워커가 전혀 가로채지 않습니다.
    - 검색 결과(장소 후보 목록, 사진 후보 최대 12장)와 캡처 미리보기·추출 결과 메시지는 바 바로 아래에만 조건부로 표시됩니다.
  - **통합 검색 결과**: 장소 후보를 클릭하면 **지도 링크(`map_url`)**, **좌표(`lat`/`lng`)**, **지역(비어 있으면 주소에서 추론)**, **메모(주소·전화, 비어 있거나 없는 항목만)**를 채웁니다. `SNS · 홈페이지 링크`(`url`) 칸은 덮어쓰지 않고 그대로 유지합니다. (후보가 1곳이면 바로 채워요)
    - 주소 형식의 검색어이거나 키워드 결과가 없으면 주소 검색 결과(좌표·도로명/지번 주소)도 함께 보여 줍니다. 주소 검색 결과에는 지도 링크가 없어 `https://map.kakao.com/link/map/…` 링크를 자동으로 만듭니다.
    - 구버전 데이터처럼 `map_url`이 비어 있고 `url`이 지도 도메인(`map.kakao.com`, `place.map.kakao.com`, `map.naver.com`, `naver.me`, `maps.app.goo.gl`, `google.com/maps`)이면, `📍` 지도 선택 팝업에서 그 `url`을 지도 링크로 대신 활용합니다(`src/lib/mapLinks.ts`).
    - 이미지 검색 썸네일을 가로로 보여 주고, 클릭하면 대표 이미지(`image_url`)로 바로 적용됩니다. (대표 이미지가 비어 있으면 첫 번째 사진을 자동 선택)
    - 외부 API 호출은 Vercel 서버리스 함수 `/api/kakao-place`가 대신하므로 브라우저에 API 키가 노출되지 않습니다. `NAVER_CLIENT_ID`·`NAVER_CLIENT_SECRET`(NAVER API HUB)이 설정돼 있으면 네이버 지역·이미지 검색 결과도 함께 합쳐 보여 줍니다(없어도 카카오만으로 동작).
  - **📍 내 위치 주변 찾기 (새 장소 추가 모드 전용 — 주변 장소 빠른 등록)**: 장소 담기 창의 검색 바 바로 아래 컴팩트한 크림·코랄 알약 버튼 **`📍 내 위치 주변 찾기`**가 있습니다(수정 모드에는 표시하지 않음).
    - 누르면 브라우저 현재 위치(`navigator.geolocation.getCurrentPosition`)를 받아 `GET /api/kakao-place?mode=nearby&lat=…&lng=…`를 호출합니다.
    - 서버는 카카오 로컬 카테고리 검색으로 **음식점(`FD6`) · 카페(`CE7`) · 관광명소(`AT4`) · 문화시설(`CT1`)**을 `(lng, lat)` 기준 `sort=distance`로 병렬 조회하고, 먼저 **반경 100m**로 찾은 뒤 중복을 걸러낸 결과가 **3곳 미만이면 자동으로 반경 250m**로 넓혀 다시 조회합니다. 응답의 `radiusUsed`(100|250)로 실제 반경을 알려 주고, 거리(`distance`, 미터 정수) 오름차순 **상위 10곳**의 `title`·`region`·`address`·`category`·`lat`·`lng`·`map_url`·`distance`를 돌려줍니다.
    - 결과는 버튼 아래 목록에 **거리 배지(`📍 18m`, `📍 45m`) · 카테고리 칩(음식점·카페·관광명소·문화시설) · 주소**와 함께 표시되고, 요약줄에 `반경 100m · 8곳`(250m로 넓혔으면 `100m 안 결과가 적어 넓혀 찾았어요` 안내)을 보여 줍니다. 위치 권한 거부·API 오류 시에는 한국어 안내 배너가 뜨고 버튼으로 다시 시도할 수 있습니다.
    - 목록에서 장소 1곳을 탭하면 기존 장소 검색 선택과 똑같이 `장소명`·`카테고리`(카카오 분류 → 맛집·카페·여행지·전시·문화)·`주소 / 지역`·`지도 링크(map_url)`·`전화번호`·좌표(`lat`·`lng`)를 채우고 대표 이미지 검색(`/api/kakao-place?query=…`)을 자동 실행해 첫 사진을 대표 이미지로 넣습니다. **추가로 방문 상태를 `다녀온 곳`(`visited`) + 방문일 오늘 날짜로 자동 설정**하며, 원하면 기존 `가볼 곳` 버튼으로 다시 바꿀 수 있습니다. 다른 주변 장소를 연달아 고르면(자동으로 넣어 둔 사진이 아닌 한) 새 장소 값으로 바뀝니다.
    - 장소를 고르면 주변 목록이 자동으로 접혀 1줄 요약 바(`📍 샌드카페 선택됨 · 다른 주변 장소 보기 ▾`, `nearby-quick-toggle`)로 줄어들고, 다시 탭하면 목록이 펼쳐집니다. 채운 항목은 입력칸에 바로 보이므로 완료 안내(초록 배너)는 띄우지 않고 오류·경고 배너만 남깁니다.
    - 장소 담기 창은 본문을 위/아래로 스와이프해도 시트가 내려가거나 흔들리지 않게 고정했습니다(`useSwipeToDismiss(..., { headerOnly: true })` — 드래그 닫기는 상단 핸들·헤더로만, 본문은 `overscroll-behavior: none` + 터치 바운스 차단).
  - **사진 자동 채우기(핵심)**: `📷` 버튼으로 스크린샷을 올리거나 `Ctrl+V`로 붙여넣은 뒤 `✨ 자동 채우기`를 누르면
    Gemini Vision(`gemini-3.5-flash-lite`) 또는 OpenAI(`gpt-4o-mini`)가 `{ title, phone, address, region, category, summary, photo_box }`를 뽑아 **빈 칸만** 채웁니다.
    `phone`·`address`는 메모가 비어 있을 때만 `전화: … / 주소: …` 형태로 메모에 들어가고, `photo_box`가 있으면 캡처에서 대표 사진 영역을 자동으로 잘라 대표 이미지로 넣습니다.
  - **JSON 붙여넣기**: 다른 AI가 뽑아 준 장소 정보 JSON을 통합 바 입력칸에 붙여넣고 `🔍`를 누르면 빈 칸을 채웁니다(별도 JSON 입력칸 없음).
  - **🗜️ 사진 자동 초경량 압축**: 대표 이미지 `📁 파일 선택` 이나 `📷` 캡처 첨부(`input[type=file]`) 시 브라우저 Canvas 로 긴 변 최대 **720px**(작은 사진은 확대하지 않음), **WebP(미지원 시 JPEG) 품질 0.72** 로 다시 인코딩해 약 30~90KB 이하 data URL 로 저장합니다(원본이 작은 JPEG/WebP는 그대로 유지). 90KB 를 넘으면 품질·해상도를 단계적으로 낮추고, 크롭(`photo_box`) 결과도 같은 압축을 거칩니다 — Supabase 500MB 무료 DB 용량을 아낍니다.
  - 그 아래 기본 입력 폼: `SNS · 홈페이지 링크`(`url`)+`링크 확인`, `지도 링크`(`map_url`, 📍 지역 버튼에 연결), 장소명, 요약, 대표 이미지 URL/파일 업로드(미리보기), 지역, 카테고리, 방문 상태, 방문일, 메모(좌표 `lat`/`lng`와 핀 기울기 `pin_rotation`은 🔍 검색 결과·새 장소 기본값으로 자동 저장되고 화면 입력칸은 없음)
- **데이터**: `localStorage`(`coco_place_v1`)에 CRUD 저장. 첫 실행 시 샘플 장소 6곳(가볼 곳 3곳을 먼저, 다녀온 곳 3곳을 뒤에 — 그중 4곳은 좌표·기울기 포함)이 들어 있어 `/map`을 열자마자 폴라로이드 핀이 보입니다. 첫 실행에만 자동으로 들어가며, 화면의 `샘플 복원` 버튼은 없습니다. `VITE_SUPABASE_URL`·`VITE_SUPABASE_ANON_KEY`를 넣으면 로그인한 계정의 Supabase `public.places`와 자동 동기화합니다(아래 ☁️ 클라우드 동기화 참고).

## 🚀 StackBlitz에서 열기

### 방법 1 — zip 업로드 (추천)
1. [stackblitz.com](https://stackblitz.com)에 접속(로그인 불필요, 무료).
2. 대시보드에서 **Upload project** / **Open Project → Upload** 를 선택하고 `coco-place.zip`을 올립니다.
   - 또는 StackBlitz 새 창에 zip 파일을 드래그 앤 드롭해도 됩니다.
3. 자동으로 `npm install` → `npm run dev`가 실행되며 오른쪽 미리보기 창에 앱이 뜹니다.
4. `/map` 탭은 미리보기 창 상단의 주소 뒤에 `/map`을 붙이거나(또는 새 탭에서 열어) 확인할 수 있고, 앱 안의 **포토맵** 탭 버튼으로도 바로 전환됩니다.

### 방법 2 — GitHub
이 폴더를 GitHub 저장소에 올린 뒤 `https://stackblitz.com/github/<계정>/<저장소>` 로 엽니다.

### 로컬 실행
```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 타입 체크 + 프로덕션 빌드
```

## ☁️ 클라우드 동기화 (Supabase + 이메일·비밀번호 로그인)

`VITE_SUPABASE_URL`과 `VITE_SUPABASE_ANON_KEY` 두 환경변수가 **모두** 있을 때만 켜집니다. 없으면(Supabase 를 아직 연결하지 않은 현재 라이브 포함) 이전과 똑같이 브라우저 `localStorage` 전용으로 동작하고 상단 계정 버튼도 보이지 않습니다.

- **로그인 모달**: 상단 바 오른쪽 **`로그인`** → 코코플레이스 아이디(이메일·비밀번호) 로그인 / 새 계정 만들기
  - **로그인**: `supabase.auth.signInWithPassword({ email, password })`
  - **새 계정 만들기(회원가입)**: `supabase.auth.signUp({ email, password })` (비밀번호 6자 이상·비밀번호 확인 검증). Supabase 대시보드 **Authentication → Sign In / Providers → User Signups → `Confirm email`** 이 **OFF** 이면 가입 즉시 세션이 생겨 모달이 닫히고 클라우드 동기화가 바로 시작됩니다. (켜져 있으면 가입 확인 메일 안내가 표시됩니다.)
- **로그인 직후 초기 동기화(`src/lib/placeSync.ts` → `syncPlacesOnLogin`)**:
  1. 원격 `public.places`에서 내 장소를 `sort_order asc`로 조회
  2. 원격이 비어 있으면 로컬(`localStorage`) 전체를 그대로 업로드
  3. 원격에 데이터가 이미 있으면 `starter-` 샘플은 건너뛰고 **로컬에만 있는 사용자 장소만** 원격으로 upsert 해 병합(폰에 담아 둔 장소가 날아가지 않음)
  4. `가볼 곳 위 · 다녀온 곳 아래`로 정리한 결과를 화면과 `localStorage`에 캐시
- **실시간 CRUD 동기화**: 추가·수정·삭제·방문 체크·한줄평·드래그 순서 변경은 로컬에 즉시 반영(낙관적 UI) 후, 이전 동기화 목록과 달라진 행만 `upsert`/`delete`를 큐에 넣어 순서대로 백그라운드 실행합니다. 실패해도 앱은 멈추지 않고 콘솔 경고 + 토스트(`클라우드 동기화에 실패했어요 — 이 기기에는 저장돼요`) 후 버튼이 `동기화 오류`로 바뀝니다.
- **계정 메뉴**: 로그인 상태 버튼을 누르면 **🔄 지금 다시 동기화** · **🔑 비밀번호 변경** · **📄 개인정보처리방침** · **📜 이용약관** · **로그아웃** · **⚠️ 회원 탈퇴**.
- **비밀번호 찾기**: 로그인 모달의 `비밀번호를 잊으셨나요?` → `supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/' })`. Supabase **Authentication → URL Configuration → Redirect URLs** 에 `https://coco-places.vercel.app` (과 로컬 테스트용 `http://localhost:5173`)이 들어 있어야 메일 링크가 앱으로 돌아옵니다. 돌아오면 `PASSWORD_RECOVERY` 이벤트로 새 비밀번호 설정 모달이 자동으로 열립니다.
- **회원 탈퇴 (`api/delete-account.ts`)**: `POST /api/delete-account` + `Authorization: Bearer <Supabase access_token>`. 서버 함수가 `supabaseAdmin.auth.getUser(token)` 으로 본인을 확인(토큰 없음·무효 → 401, 다른 메서드 → 405)한 뒤 `public.places` 에서 `user_id` 행을 지우고 `supabaseAdmin.auth.admin.deleteUser(user.id)` 로 계정을 삭제합니다. 장소 삭제는 먼저 service_role admin 클라이언트로 시도하고(`supabase/schema.sql` 의 `service_role` GRANT 가 있는 경우), 테이블 권한이 없어 실패하면 이용자 본인의 access_token + RLS(`places_delete_own`) 로 삭제하는 폴백을 탑니다. Vercel 환경변수 **`SUPABASE_SERVICE_ROLE_KEY`**(서버 전용 · `VITE_` 접두사 금지)가 필요합니다.
- **보안**: 테이블은 RLS 로 `auth.uid() = user_id` 행만 SELECT/INSERT/UPDATE/DELETE 가능합니다. anon 키는 공개돼도 되는 공개 키이고, 로그인한 본인 행만 접근됩니다. `SUPABASE_SERVICE_ROLE_KEY` 는 서버 함수에서만 읽으며 브라우저 번들·저장소에 넣지 않습니다.

### 1) Supabase 프로젝트 만들기 + SQL 실행
1. [supabase.com](https://supabase.com) → 로그인 → **New project** (이름 예: `coco-places`, 비밀번호·리전 선택).
2. 프로젝트가 준비되면 왼쪽 **SQL Editor** → **New query** → 이 저장소의 [`supabase/schema.sql`](supabase/schema.sql) 파일 전체를 붙여넣고 **Run**.
   - `public.places` 테이블(기본 키 `(user_id, id)`, `status` 는 `wish`/`visited` 체크)와 공유방 확장 컬럼 `room_id`·`author_name`, `(user_id, sort_order)`·`(room_id, sort_order)` 인덱스, RLS 활성화, `public.rooms`·`public.room_members` 테이블과 RLS, 헬퍼 `is_room_member(uuid)`, RPC `create_room`·`join_room_by_code`, GRANT, Realtime publication 이 한 번에 적용됩니다. 여러 번 실행해도 안전합니다.
3. 왼쪽 **Project Settings → API** 에서 **Project URL** 과 **anon public** 키를 복사합니다.

### 2) Google 로그인 허용 (Google Cloud + Supabase)
1. [Google Cloud Console](https://console.cloud.google.com) → 프로젝트 선택/생성 → **API 및 서비스 → OAuth 동의 화면**에서 외부(External) 유형으로 앱 이름·이메일을 입력하고 저장합니다(테스트 중이면 **테스트 사용자**에 본인 구글 계정 추가).
2. **API 및 서비스 → 사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID** → 애플리케이션 유형 **웹 애플리케이션**.
   - **승인된 리디렉션 URI** 에 `https://<프로젝트-ref>.supabase.co/auth/v1/callback` 을 추가합니다. (`<프로젝트-ref>`는 Supabase Project URL 의 `https://xxxx.supabase.co` 에서 `xxxx`)
   - 만든 **클라이언트 ID**와 **클라이언트 보안 비밀**을 복사합니다.
3. Supabase 대시보드 → **Authentication → Providers → Google** → Enable → Client ID / Client Secret 붙여넣기 → **Save**.
4. Supabase 대시보드 → **Authentication → URL Configuration**:
   - **Site URL**: `https://coco-places.vercel.app`
   - **Redirect URLs**: `https://coco-places.vercel.app`, `http://localhost:5173` (미리보기 주소를 쓰려면 그 주소도 추가)

### 3) Vercel 환경변수 + Redeploy
1. Vercel 프로젝트 → **Settings → Environment Variables**
2. `VITE_SUPABASE_URL` = Project URL, `VITE_SUPABASE_ANON_KEY` = anon public 키 → **Save**(Production·Preview·Development 체크)
   - 네이버 로그인까지 쓸 경우 `NAVER_LOGIN_CLIENT_ID`·`NAVER_LOGIN_CLIENT_SECRET`·`SUPABASE_SERVICE_ROLE_KEY` 도 같은 곳에 추가합니다(`.env.example` 참고).
3. **Deployments → 최신 배포 ⋯ → Redeploy** (환경변수는 새 배포부터 적용). 배포 후 상단 바 오른쪽에 **`로그인`** 버튼이 나타나면 연결된 것입니다.

### 로컬에서 확인하려면
프로젝트 루트 `.env`(또는 `.env.local`)에 두 값을 넣고 `npm run dev`. Supabase Auth 의 Redirect URLs 에 `http://localhost:5173` 이 들어 있어야 로그인 후 돌아옵니다.

## 👥 모임별 공유방 (초대 링크 · 방 전환)

키즈모임 · 반려동물 모임 · 사교모임처럼 **모임별 공유방**을 만들어 초대 링크나 8자리 초대 코드로 친구를 부르고, 그 방의 장소만 함께 보고 담을 수 있습니다. (로그인 필요 · `supabase/schema.sql` 적용 후 사용 가능)

- **공유방 탭 (`/rooms`) 안에서 방 열기**: 하단(모바일)·상단(데스크톱) 탭바의 `공유방`을 누르면 방 목록(`RoomsPage.tsx`)이 뜨고, 목록에서 방을 고르거나 방을 새로 만들거나 초대 코드(`?join=CODE`)로 참여하면 모아보기(`/`)로 이동하지 않고 **`/rooms` 안에 머문 채** 그 방의 장소를 `BoardPage`로 보여 줍니다(탭바 `공유방` 활성 유지). 방 화면 왼쪽 위의 `← 공유방` 버튼(`RoomBackHeader.tsx`)을 누르면 목록으로 돌아가고, `모아보기` 탭을 누르면 `activeRoomId`가 `null`로 돌아가 내 장소 전용 화면을 보여 줍니다. 방 화면 히어로(`오늘 어디 갈까?` · `나들이 코스` 옆)의 `초대·멤버` 버튼은 초대 코드·초대 링크·멤버 목록이 있는 방 정보 모달(`openRoomModal('info')`)을 바로 엽니다. 포토맵(`/map`)·내 주변(`/nearby`)에서는 지금처럼 `RoomBar`가 그대로 보입니다.
- **방 전환 바 (`src/components/RoomBar.tsx`)**: 모아보기(딥링크 등)·포토맵 상단에 `🏠 내 장소` + 참여 중인 공유방 칩(`🧸 키즈모임` …) + `＋ 방 만들기 / 참여`. 공유방을 고르면 그 방의 장소만 표시되고, `🏠 내 장소`(개인 장소·`localStorage`)와는 절대 섞이지 않습니다. 비로그인이면 `＋ 공유방`을 눌렀을 때 로그인 모달을 안내합니다.
- **공유방 모달 (`src/components/RoomModal.tsx`)**:
  - **방 만들기**: 이모지 프리셋(`🧸 🐶 🍷 ☕ ✈️ 🍽️`) + 추천 이름 칩(`키즈모임` · `반려동물 모임` · `사교모임`) + 직접 입력 → RPC `create_room(name, emoji)` (초대 코드 자동 생성, 방장을 `room_members`에 `owner`로 등록)
  - **코드로 참여**: 초대 코드 입력 → RPC `join_room_by_code(code)` (대소문자 무시)
  - **방 정보 · 초대**: 8자리 초대 코드, 초대 링크 `https://coco-places.vercel.app/?join=CODE` 복사, 참여 멤버 수·목록, 방 나가기(멤버) / 방 삭제(방장·방 장소까지 cascade)
  - **초대 링크 딥링크**: `?join=CODE`로 들어오면 주소창을 정리하고, 비로그인이면 로그인 모달에 초대 코드 안내를 띄워 두었다가 **로그인 완료 직후 자동으로 참여**합니다.
- **실시간 동기화 (`src/lib/roomSync.ts`)**: 방을 고르면 Supabase에서 그 방 장소(`room_id = 방`)를 불러오고, Supabase Realtime(`postgres_changes` on `places` filtered by `room_id`) + 탭 포커스/가시성 복귀 시 재조회로 다른 사람이 올린 장소·✓ 체크가 바로 보입니다. 공유방 장소는 `room_id`·`author_name`(담은 사람)을 함께 저장하고 카드에 `👤 이름` 태그로 표시합니다.
- **권한(RLS)**: 개인 장소(`room_id is null`)는 본인만, 공유방 장소는 `is_room_member(room_id)`(security definer 헬퍼)인 방 멤버만 조회·수정할 수 있고, 삭제는 담은 본인 또는 방장만 가능합니다. 회원 탈퇴(`/api/delete-account`)는 내가 방장인 방과 내 멤버 행을 함께 정리합니다.

## 🔍 장소·주소·사진 자동 찾기 (Vercel 서버리스 함수)

`api/kakao-place.ts`는 Vercel Node 서버리스 함수입니다. `KAKAO_REST_API_KEY` 환경변수로 카카오 API를 서버에서 호출하고, `NAVER_CLIENT_ID`·`NAVER_CLIENT_SECRET`가 모두 있으면 NAVER API HUB(네이버 클라우드 플랫폼) 검색 API도 함께 호출합니다.

- 호출: `GET /api/kakao-place?query=<장소명 또는 도로명·지번 주소>` (프론트에서는 `src/lib/kakao.ts`의 `searchKakaoPlace()`가 호출)
- **내 위치 주변 찾기**: `GET /api/kakao-place?mode=nearby&lat=<위도>&lng=<경도>` (프론트에서는 `searchNearbyKakaoPlace()`가 호출, 새 서버 함수 파일을 만들지 않고 같은 함수 안에서 처리). 카카오 로컬 카테고리 검색 `https://dapi.kakao.com/v2/local/search/category.json?category_group_code=FD6|CE7|AT4|CT1&x=<lng>&y=<lat>&radius=100|250&sort=distance&size=10`을 카테고리별로 병렬 호출합니다. 먼저 `radius=100`으로 찾고 중복 제거 후 총 결과가 3곳 미만이면 `radius=250`으로 넓혀 재조회하며, 응답은 `{ mode: "nearby", center: { lat, lng }, radiusUsed: 100 | 250, places: [{ id, title, region, address, category, categoryGroup, lat, lng, map_url, distance, phone? }] }`(거리 오름차순 상위 10곳, `distance`는 미터 정수). 좌표가 빠지거나 범위를 벗어나면 `400 INVALID_COORDINATES`입니다.
- 카카오 로컬 키워드 검색 `https://dapi.kakao.com/v2/local/search/keyword.json?query=…&size=5` → `places[]`의 `name`, `address`, `roadAddress`, `phone`, `placeUrl`, `lat`, `lng`, `category`, `region` (`place_url`이 없으면 `https://map.kakao.com/link/map/<이름>,<lat>,<lng>` 생성)
- 카카오 로컬 주소 검색 `https://dapi.kakao.com/v2/local/search/address.json?query=…&size=5` → 키워드 결과가 없거나 주소 형식 질의(`성주순환로1길 8-3`, `성산리 123-4` 등)일 때 호출해 좌표·주소·지역을 보완
- 카카오(다음) 이미지 검색 `https://dapi.kakao.com/v2/search/image?query=…&size=6` → `images[]`의 `imageUrl`, `thumbnailUrl`, `displaySitename`
- (선택) NAVER API HUB 지역 검색 `https://naverapihub.apigw.ntruss.com/search/v1/local?query=…&display=5` / 이미지 검색 `https://naverapihub.apigw.ntruss.com/search/v1/image?query=…&display=6&sort=sim` → 헤더 `X-NCP-APIGW-API-KEY-ID`(=`NAVER_CLIENT_ID`)·`X-NCP-APIGW-API-KEY`(=`NAVER_CLIENT_SECRET`)로 두 값이 모두 설정됐을 때만 호출합니다. 제목의 `<b>` 태그는 지우고, 카카오와 중복되는 장소·사진 URL은 걸러 합칩니다(`displaySitename: "네이버"`). 네이버 호출이 실패하거나 타임아웃이 나도 카카오 결과는 200으로 정상 반환하고 `naverError`를 함께 내려줍니다.
- `KAKAO_REST_API_KEY`가 없으면 `500 { "error": "KAKAO_REST_API_KEY_MISSING", "message": "…" }`를 돌려주고, 모달에 안내 배너가 표시됩니다.
- `vercel.json`의 rewrites는 `/api/` 경로를 SPA fallback(`index.html`)에서 제외해 `/api/kakao-place`가 서버리스 함수로 그대로 전달되게 합니다.

### 1) 카카오 REST API 키 발급
1. [Kakao Developers](https://developers.kakao.com)에 로그인 → **내 애플리케이션** → 애플리케이션 선택(없으면 **애플리케이션 추가하기**로 새로 만들기)
2. **앱 키**에서 **REST API 키**를 복사합니다.
3. **카카오맵** 사용을 켜지 않아도 로컬 키워드·주소 검색은 REST API 키만으로 동작합니다. (카카오 개발자 콘솔의 API 사용 설정에서 `카카오맵`이 꺼져 있으면 켜 주세요.)

### 1-1) (선택) NAVER API HUB 검색 API 키 발급
1. [네이버 클라우드 플랫폼 콘솔](https://console.ncloud.com)에 로그인 → **Menu** → **All Services** → **Application Services** → **NAVER API HUB**
2. **Subscription**에서 **서비스 이용 신청**을 마친 뒤 **Application** → **Application 등록** → 사용할 API(지역 검색·이미지 검색)를 선택하고 이름을 입력해 등록합니다.
3. 등록한 Application의 **API 관리 → 인증 정보**에서 **Client ID**와 **Client Secret**을 복사합니다.
4. Vercel 환경변수에 `NAVER_CLIENT_ID`(Client ID), `NAVER_CLIENT_SECRET`(Client Secret)을 등록합니다. (둘 중 하나만 있으면 네이버 검색은 호출하지 않습니다.)
   - 기존 `developers.naver.com` 키는 NAVER API HUB 호출에 쓸 수 없어 새로 발급받아야 합니다.

### 2) Vercel 환경변수 등록 + Redeploy
1. [Vercel](https://vercel.com) → 프로젝트 → **Settings** → **Environment Variables**
2. Key: `KAKAO_REST_API_KEY` / Value: 복사한 REST API 키 → **Save** (Production·Preview·Development 모두 체크)
   - 네이버 검색(NAVER API HUB)도 쓸 경우 `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`도 같은 방법으로 추가합니다.
3. **Deployments** 탭에서 최신 배포 오른쪽 `⋯` → **Redeploy** (환경변수는 새 배포부터 적용됩니다.)
4. 배포가 끝나면 앱에서 우측 하단 **`+` 버튼(장소 담기)** → 통합 바 입력칸에 장소명·주소를 입력하고 **🔍** 버튼(또는 Enter)으로 확인합니다.

### 로컬에서 `/api` 함수까지 테스트하려면
- `vercel dev`(Vercel CLI)로 실행하면 `/api/kakao-place`도 함께 실행됩니다. (`KAKAO_REST_API_KEY`과 필요 시 `NAVER_CLIENT_ID`·`NAVER_CLIENT_SECRET`은 `.env` 또는 셸 환경변수로 지정)
- `npm run dev`(Vite)만 실행하면 `/api` 함수가 없으므로 검색 버튼은 "검색 API(/api/kakao-place)를 찾지 못했어요" 안내를 보여 줍니다.

## 🔑 사진 자동 채우기 테스트 방법

1. **`+` 버튼(장소 담기)** 모달 맨 위 통합 검색·등록 바에서 **📷** 버튼으로 사진을 고르면(또는 이미지를 붙여넣으면) 아래에 `API 키가 아직 없어요` 안내와 **`🔑 AI 설정`** 버튼이 나타납니다. 이 버튼을 누릅니다. (`내 정보` 시트에는 `AI 설정` 메뉴가 없습니다.)
2. **Google Gemini**를 선택하고 키를 붙여넣습니다. (무료 키 발급: <https://aistudio.google.com/apikey>)
   - OpenAI를 쓸 경우 **OpenAI**를 선택하고 `sk-...` 키를 입력하면 `gpt-4o-mini`로 동작합니다.
3. `저장`을 누릅니다. 키는 이 브라우저의 `localStorage`(`coco_place_api_keys_v1`)에만 저장되며, 다른 곳으로 전송되지 않습니다.
   - 대안: 프로젝트 루트에 `.env` 파일을 만들어 `VITE_GEMINI_API_KEY=...` / `VITE_OPENAI_API_KEY=...` 로 지정할 수도 있습니다. (`.env.example` 참고)
4. **`+` 버튼(장소 담기)** → 모달 맨 위 **통합 검색·등록 바**에서:
   - **📷** 버튼으로 지도·블로그·예약 화면 스크린샷을 선택하거나, 모달이 열린 상태에서 스크린샷을 `Ctrl+V`(macOS `⌘+V`)로 붙여넣습니다.
   - 바 아래에 나타난 썸네일 옆 **`✨ 자동 채우기`** 버튼을 누릅니다.
   - 결과 배너에 `빈 칸에 채움: …` / `이미 내용이 있어 유지: …` 와 찾은 전화·주소가 표시되고, 빈 칸이 자동으로 채워집니다.
   - 실패(키 오류·한도 초과·네트워크 등) 시 빨간 배너에 원인이 표시됩니다.
5. API 키 없이도 통합 바 입력칸에 아래 형식 JSON을 붙여넣고 **🔍**를 누르면 빈 칸 채우기를 테스트할 수 있습니다.
   ```json
   {
     "title": "성밖숲 한옥 로스터리",
     "phone": "054-933-0000",
     "address": "경북 성주군 성주읍 성밖숲길 12",
     "region": "성주",
     "category": "카페",
     "summary": "왕버들 숲이 보이는 한옥 카페."
   }
   ```

### 참고 — `AI 설정`의 노출 주의
브라우저에서 Vision API를 직접 호출하므로 키가 클라이언트에 들어갑니다. StackBlitz 테스트·개인용으로만 쓰고, 공개 배포 시에는 키를 서버리스 함수 뒤로 옮기세요.

## 🔗 `링크 확인` (OG 메타데이터) 동작

- 기본으로 내장 Vercel 서버리스 함수 **`/api/og?url={인코딩된 링크}`** 가 링크 페이지의 OG 메타데이터(제목·설명·대표 이미지)를 대신 읽어 `{ "title": "...", "description": "...", "image": "..." }` JSON 으로 돌려줍니다(6초 타임아웃·최대 512KB·내부망 주소 차단).
  - 채워지는 빈 칸: 장소명 ← title, 요약 ← description, 대표 이미지 ← image
  - **YouTube(youtube.com/watch·youtu.be·youtube.com/shorts·/live·/embed)**: oEmbed(제목·썸네일)에 더해 시청 페이지 HTML 을 최대 2MB 까지 스트리밍으로 읽어 더보기란(`shortDescription` 또는 `attributedDescription.content`)을 찾습니다. 설명글에서 **지도 링크**(`naver.me`·`map.naver.com`·`place.map.kakao.com`·`map.kakao.com`·`kko.to`·`maps.app.goo.gl`·`google.com/maps` 등)·**한국 주소**(도로명/지번)·**가게 이름 힌트**(상호·가게·매장·장소·식당·카페·위치 라벨, 📍·🏠 줄, 목록/타임스탬프 줄 + 주소)를 뽑아 응답에 `mapUrl`·`address`·`placeHint` 로 함께 내려주고, `description` 에는 설명글 앞부분(최대 220자)을 넣습니다.
  - 앱은 `placeHint` 가 있으면 영상 제목 대신 장소명으로 쓰고, `mapUrl`→지도 링크 칸, `address`→메모(주소)·지역 칸에 채운 뒤 좌표가 비어 있으면 주소(또는 가게명)로 장소 검색(`/api/kakao-place`)을 한 번 자동 실행해 후보·좌표·사진을 제안합니다.
  - `[📋 붙여넣기 & 채우기]`·URL 붙여넣기·`?add_url=` 공유 단축어·`[링크 확인]` 버튼이 모두 이 함수를 사용합니다.
- `.env`의 `VITE_OG_FUNCTION_URL`에 **다른 OG 메타데이터 서버리스 함수 주소**를 지정하면 `/api/og` 대신 그 함수를 호출합니다.
  - 호출 형식: `GET {VITE_OG_FUNCTION_URL}?url={인코딩된 링크}` (중첩 `og`/`data` 객체도 허용)
- 함수가 없거나 호출이 실패하면, `링크 확인`은 **수동 입력 안내 배너**를 보여 주고 앱은 그대로 정상 동작합니다. (직접 입력·사진 자동 채우기는 영향 없음)
- **카테고리 자동 분류 (`src/lib/category.ts`)**: `handleCheckLink`(붙여넣기·`?add_url=`·`[링크 확인]` 공통)는 카테고리 칸이 비어 있을 때 링크 제목·설명·가게명 힌트에서 키워드를 가중치로 매칭해 실제 카테고리 옵션(카페·맛집·여행지·숙소·전시·문화·쇼핑·체험) 중 가장 알맞은 값을 채웁니다. 단서가 없으면 비워 두고, 사용자가 이미 입력한 카테고리는 덮어쓰지 않습니다(링크로 자동 분류된 값은 뒤에 카카오 장소 후보를 고르면 더 정확한 값으로 바뀔 수 있음). 유튜브 배너에도 `카테고리`가 함께 채워졌다고 안내합니다.

## 🌦️ `날씨` (`/api/weather`) 동작

- 서버리스 함수 **`GET /api/weather?lat=<위도>&lng=<경도>&date=<YYYY-MM-DD, 선택>`** 가 날씨를 돌려줍니다. `date` 가 없거나 비면 오늘(Asia/Seoul)입니다.
- **국내 좌표**(`32.5 <= lat <= 39.0`, `124.0 <= lng <= 132.5`)이고 요청 날짜가 **오늘~+3일**(단기예보 범위)이면 **기상청 단기예보 조회서비스**(`apis.data.go.kr/1360000/VilageFcstInfoService_2.0`)를 씁니다.
  - 기상청 공식 LCC 격자 변환(`RE=6371.00877, GRID=5.0, SLAT1=30.0, SLAT2=60.0, OLON=126.0, OLAT=38.0, XO=43, YO=136`)으로 `(nx, ny)` 를 계산합니다(성주읍 `35.9246, 128.2802` → `83, 92`).
  - 발표시각 `base_time` 은 `0200·0500·0800·1100·1400·1700·2000·2300` 중 현재 시각 기준 최신 확정 발표(발표 + 10분 뒤, 새벽 02:10 이전이면 전날 `2300`)를 고릅니다. 결과가 NODATA면 직전 발표시각으로 한 번 더 시도합니다.
  - `getVilageFcst` 에서 최고(`TMX`)·최저(`TMN`, 없으면 당일 `TMP` min/max)·강수확률(`POP` max)·하늘상태(`SKY`)·강수형태(`PTY`), 오늘이면 `getUltraSrtNcst`(초단기실황, 매시 40분경부터 조회 가능)에서 현재 기온(`T1H`)·강수형태(`PTY`)를 함께 읽습니다.
- **기상청 키 미등록·오류·데이터 없음, 4~16일 뒤 예보, 해외 좌표**는 서버에서 즉시 **Open-Meteo**(`api.open-meteo.com/v1/forecast`, 키 없음)로 자동 폴백합니다.
- 두 경로 모두 같은 JSON 스키마로 답합니다: `{ source: 'kma' | 'open-meteo', date, isToday, temp(현재 기온·오늘만), tempMin, tempMax, precipProb, condition, emoji, code, kma?: { nx, ny, baseDate, baseTime, ncstBaseDate?, ncstBaseTime? }, fallbackReason?, fetchedAt }`.
- 응답 헤더는 `Cache-Control: public, s-maxage=900, stale-while-revalidate=1800`(15분 CDN 캐시, 오류는 `no-store`)입니다.
- Vercel 환경변수 **`KMA_API_KEY`** = 공공데이터포털 `기상청_단기예보 조회서비스` 일반 인증키(Decoding). 키가 없거나 미등록이어도 Open-Meteo 로 계속 동작합니다(응답 `source: 'open-meteo'`, `fallbackReason: 'KMA_API_KEY_MISSING'` 등).
- 브라우저(`src/lib/weather.ts`)는 `/api/weather` 를 먼저 호출하고, 서버 함수 자체가 실패(네트워크·5xx·비JSON — 예: `npm run dev` 로 `/api` 없이 실행)할 때만 Open-Meteo 를 직접 호출합니다. 캐시는 좌표 반올림(≈1.1km)·날짜 키로 메모리 + sessionStorage 30분(`coco_weather_v2:`).

## 📁 프로젝트 구조

```
coco-place/
├─ index.html
├─ package.json
├─ vite.config.ts
├─ vercel.json               # /api/* 제외 SPA fallback rewrite
├─ tsconfig.json
├─ .env.example
├─ api/
│  ├─ kakao-place.ts         # Vercel 서버리스 함수: 카카오 키워드·주소·이미지·주변 찾기(mode=nearby) + (선택) 네이버 지역·이미지 검색
│  ├─ delete-account.ts      # Vercel 서버리스 함수: 회원 탈퇴(토큰 검증 → public.places 내 행 삭제 → 계정 삭제)
│  ├─ naver-auth.ts          # Vercel 서버리스 함수: 네이버 로그인 브리지(OAuth → Supabase magiclink 토큰)
│  ├─ og.ts                  # Vercel 서버리스 함수: 링크 OG 메타데이터(제목·설명·대표 이미지) 추출
│  └─ weather.ts             # Vercel 서버리스 함수: 기상청 단기예보(동네예보)·초단기실황 → Open-Meteo 자동 폴백
├─ supabase/
│  └─ schema.sql             # public.places · rooms · room_members + RLS · RPC · Realtime (SQL Editor 에 붙여넣고 실행)
├─ public/covers/            # 샘플 카드용 SVG 커버 6종
└─ src/
   ├─ main.tsx
   ├─ App.tsx                # 상태·라우팅·localStorage 저장·로그인/동기화 연결
   ├─ types.ts
   ├─ styles.css
   ├─ hooks/usePathname.ts   # '/' ↔ '/map' History API 라우터
   ├─ data/starterPlaces.ts  # 샘플 장소 6곳(4곳 좌표·기울기 포함)
   ├─ lib/
   │  ├─ storage.ts          # localStorage CRUD(장소·API 키·보기 방식)
   │  ├─ supabase.ts         # 환경변수가 있을 때만 Supabase 클라이언트 생성(없으면 null)
   │  ├─ placeSync.ts        # 이메일·비밀번호 로그인/회원가입, 초기 병합(syncPlacesOnLogin)·diff 기반 CRUD 동기화
   │  ├─ roomSync.ts         # 모임별 공유방 — 방 목록·생성/참여 RPC·멤버·방 장소 CRUD diff·Realtime 구독
   │  ├─ placeOrder.ts       # 표시 순서 — 가볼 곳 위 / 다녀온 곳 아래 안정 그룹 정렬
   │  ├─ vision.ts           # Gemini 3.5 Flash-Lite / GPT-4o mini 캡처 추출 + photo_box 크롭
   │  ├─ textPlaceParser.ts  # 무료 규칙 파서 — 인스타·블로그 본문/OCR 글자 → 장소명·주소·메모·전화·카테고리
   │  ├─ ocr.ts              # 무료 OCR(Tesseract.js 한국어, 다크 모드 색 반전, lazy-load)
   │  ├─ shareTarget.ts      # 안드로이드 이미지 공유(share_target) — ?shared_image=1 확인·Cache Storage에서 File 꺼내기
   │  ├─ kakao.ts            # /api/kakao-place 호출·지역 추론·카테고리 제안·내 위치 주변 찾기(searchNearbyKakaoPlace)
   │  ├─ category.ts         # 링크 제목·설명·가게명 힌트 기반 카테고리 자동 분류
   │  ├─ mapLinks.ts         # 지도 링크·SNS 링크 구분, 지도 4종 링크 생성, 원터치 길찾기 4종(buildNaviChoices), 도메인별 버튼 문구
   │  ├─ weather.ts          # 무료 날씨 배지 — /api/weather(기상청 단기예보 → Open-Meteo 폴백)·WMO 코드 매핑·메모리/sessionStorage 30분 캐시(coco_weather_v2)
   │  ├─ footprint.ts        # 📸 발자국 포스터 — 방문 통계·커버 거리·콜라주 슬롯·1080×1350 canvas 그리기·PNG Blob
   │  ├─ routeSort.ts        # 🧭 최단 동선 — Haversine Nearest-Neighbor + 2-opt(첫 장소 출발/현재 위치 출발)
   │  ├─ og.ts               # 링크 OG 메타데이터 (기본 /api/og, VITE_OG_FUNCTION_URL 로 교체 가능)
   │  ├─ geo.ts              # Haversine 거리 계산·거리 배지 문구·Geolocation Promise 유틸
   │  ├─ imageCompress.ts    # 사진 Canvas 초경량 압축(720px·WebP/JPEG 0.72, 90KB 초과 시 적응 조정)
   │  ├─ scrollLock.ts       # iOS Safari 뒷페이지 스크롤 잠금(참조 카운트 body fixed · touchmove 가드)
   │  ├─ useSwipeToDismiss.ts # 모달 시트 아래로 쓸어내려 닫기 제스처 훅
   │  ├─ useVisualViewportFit.ts # iOS 가상 키보드가 올라와도 모달이 가려지지 않게 visualViewport 영역에 맞추는 훅
   │  └─ imageFallback.ts    # 인라인 SVG 대체 이미지
   └─ components/
      ├─ TopBar.tsx          # 헤더 — ⚙️ 설정 버튼 · 계정/동기화 메뉴 · 데스크톱 🌙 전환
      ├─ SettingsModal.tsx   # ⚙️ 설정 창 — 화면 모드 · 단축어 · AI/지도 검색 설정 · 약관
      ├─ LoginModal.tsx      # 로그인 모달(이메일·비밀번호 로그인 / 새 계정 만들기 / 비밀번호 찾기)
      ├─ LegalModal.tsx      # 개인정보처리방침 · 이용약관 탭 모달
      ├─ ChangePasswordModal.tsx # 비밀번호 변경 · 비밀번호 찾기 후 새 비밀번호 설정 모달
      ├─ DeleteAccountModal.tsx  # 회원 탈퇴 확인 모달
      ├─ RoomBar.tsx         # 포토맵 등 상단 공유방 전환 바(🏠 내 장소 · 공유방 칩 · ＋ 방 만들기/참여)
      ├─ RoomBackHeader.tsx  # `/rooms` 방 화면 왼쪽 위 ← 공유방 뒤로가기 + 현재 방 배지
      ├─ RoomModal.tsx       # 공유방 만들기 · 초대 코드로 참여 · 방 정보/초대 링크·멤버·나가기/삭제 모달
      ├─ BoardPage.tsx       # 모아보기 — 필터·보기 전환(카드/리스트/앨범)·꾹 누르기 편집·드래그 순서 변경
      ├─ PlaceCard.tsx       # ⊞ 카드 보기 폴라로이드 카드
      ├─ PlaceListItem.tsx   # ☰ 리스트 보기 한 줄(지역·요약·썸네일)
      ├─ PlaceAlbumItem.tsx  # ▦ 앨범 보기 정사각 타일
      ├─ PlaceDetailModal.tsx # 🔍 장소 상세 보기 모달(읽기 전용) + 우상단 ✏️ 수정
      ├─ QuickReviewModal.tsx # ✏️ 한줄평 입력 팝업(✓ 체크 토스트 버튼) — 기존 메모 기본값
      ├─ MapPicker.tsx       # 📍 지역 태그 → 지도 선택 팝업(카카오맵·네이버지도·티맵·구글지도) + 🧭 NaviPicker(원터치 길찾기)
      ├─ RecommendModal.tsx  # 🎲 조건 맞춤 `오늘 어디 갈까?` 룰렛(거리·방문 여부·태그·슬롯 애니메이션·길찾기)
      ├─ WeatherBadge.tsx    # 🌦️ 무료 날씨 배지(상세 보기·코스 카드·코스 장소)
      ├─ FootprintPosterModal.tsx # 📸 방문 발자국 포스터 미리보기·PNG 저장·공유
      ├─ CoverFallback.tsx
      ├─ MapPage.tsx         # 카카오맵 SDK(기본) + Leaflet 폴백 + 폴라로이드 핀
      ├─ PlaceModal.tsx      # 담기/수정 + 통합 검색·등록 바(검색·링크·JSON·사진) + 자동 채우기
      └─ ApiKeyModal.tsx     # AI 설정(Vision API 키)
```

## 🧪 기술 메모

- **의존성**: `react@18`, `react-dom@18`, `leaflet@1.9`, `@supabase/supabase-js@2.120`, `@types/leaflet`, `vite@6`, `typescript`, `@vitejs/plugin-react`
- **서버리스 함수**: `api/kakao-place.ts`·`api/delete-account.ts`·`api/naver-auth.ts`·`api/og.ts`·`api/weather.ts`는 `@vercel/node` 없이 Vercel Node 런타임의 `(req, res)` 시그니처와 최소 타입으로 작성했습니다. `tsconfig.json`의 `include`에 `api`가 포함되어 `tsc --noEmit`이 함께 검사합니다. 키는 `KAKAO_REST_API_KEY`, `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`, `NAVER_LOGIN_CLIENT_ID`, `NAVER_LOGIN_CLIENT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `KMA_API_KEY`(서버 환경변수)에만 있고 프론트 번들에는 들어가지 않습니다.
- **포토맵 지도 엔진**: `MapPage.tsx` 는 `VITE_KAKAO_JS_KEY` 가 있으면 카카오맵 JS SDK(`src/lib/kakaoMaps.ts` 동적 로더, `autoload=false`)로 먼저 시도하고, SDK 로드 실패(8초 타임아웃)·키 없음·국내 좌표 없음이면 기존 Leaflet/CARTO 지도를 그대로 보여 줍니다. 카카오맵은 `CustomOverlay`(폴라로이드 핀·작은 핀·코스 숫자 핀)와 `Polyline`(코스 동선 — `strokeStyle: 'dashed'` 가 이 SDK 버전에서 둥근 점선으로 렌더됨)으로 그리고, 줌 레벨은 `카카오 레벨 = 20 - Leaflet 줌` 대응(`level <= 7` → 폴라로이드 핀). 카카오 JavaScript 키는 브라우저 번들에 들어가는 공개 클라이언트 키라 `Config` 환경변수로 두며, 카카오 디벨로퍼스 [플랫폼 > Web > 사이트 도메인]에 `https://coco-places.vercel.app` 이 등록돼 있어야 합니다.
- **지도 타일 폴백(CARTO·Esri·OSM)**: Leaflet 경로는 `react-leaflet` 없이 `useEffect`에서 `L.map` / `L.tileLayer` / `L.marker(L.divIcon(...))`를 직접 다룹니다. 지도 타일은 **CARTO Basemaps Voyager** (`https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=...`)를 기본으로 사용합니다. Vercel 환경변수 `VITE_CARTO_API_KEY`(무료 키: https://carto.com/basemaps/apikey)가 없거나 워터마크 타일(HTTP 200·약 2KB)만 오면 시작 시 probe 로 감지해 **Esri World Street Map → OpenStreetMap** 순으로 자동 전환합니다(연속 `tileerror` 4회 시에도 다음 소스로 전환). CARTO raster 타일은 **z18 이 최대**라 `maxNativeZoom: 18`·`maxZoom: 20` 으로 두어 19~20 단계에서도 z18 타일을 키워 에러 없이 보여 줍니다. Leaflet 의 `detectRetina` 는 레티나 기기에서 요청 z 를 +1(z19)해 403 이 나므로 쓰지 않고, 레티나 기기에서는 Leaflet 이 URL 의 `{r}` 을 자동으로 `@2x`(512px) 로 채워 고화질 z18 타일을 받습니다.
- 모든 데이터는 브라우저 `localStorage`에 저장됩니다. (`coco_place_v1` = 장소 목록, `coco_place_api_keys_v1` = API 키, `coco_place_view_v1` = 마지막 모아보기 보기 방식 `card`·`list`·`album`) `VITE_SUPABASE_URL`·`VITE_SUPABASE_ANON_KEY`가 설정돼 있고 로그인하면 같은 목록이 Supabase `public.places`에도 동기화됩니다(로그아웃해도 `localStorage` 캐시는 남음). Supabase 세션 토큰은 supabase-js 가 브라우저 `localStorage`의 `sb-<ref>-auth-token` 키에 보관합니다.

## ✨ 무료 4대 기능 (2026-12-25)

추가 과금 없이(무료 API·브라우저 기능만) 동작하는 네 가지 기능입니다.

- **🎲 조건 맞춤 `오늘 어디 갈까?` 룰렛 (`src/components/RecommendModal.tsx`)**
  - 진입점: 모아보기·공유방(방 화면) 히어로의 `🎲 룰렛` 버튼(`data-testid="recommend-open"`), `내 주변` 히어로의 `🎲 룰렛` 버튼(`nearby-roulette-open`).
  - 조건: **방문 여부** `전체` / `미방문만` / `재방문 희망`(`revisit`), **거리** `전체` / `10km 이내` / `30km 이내`(현재 위치 기준 Haversine, 좌표 없는 곳은 제외 안내), **태그**(지금 장소들에 붙은 실용 태그, 여러 개면 모두 가진 곳). 조건을 바꿀 때마다 `조건에 맞는 장소 N곳` 후보 수를 실시간 표시.
  - `룰렛 돌리기` → 폴라로이드 카드 릴이 슬롯처럼 넘어가는 2.3초 애니메이션(`prefers-reduced-motion` 이면 생략) 끝에 1곳 당첨. 결과 카드에서 `다시 돌리기`(직전 당첨 제외) · `길찾기`(4종 시트) · `상세 보기`.
- **📸 VISIT 도장 `발자국 포스터` (`src/lib/footprint.ts`, `src/components/FootprintPosterModal.tsx`)**
  - 진입점: `내 정보` 시트의 `방문 발자국 포스터` 행(다녀온 곳 수 배지), 모아보기 필터 패널의 `발자국 포스터` 칩(다녀온 곳이 있을 때), `다녀온 곳` 탭 활성 줄의 칩.
  - 1080×1350 canvas 포스터: `YYYY 나의 발자국` 제목·연도, 방문 장소 수·총 방문 횟수·커버 거리(km — 방문 순서대로 이은 직선 합), 베스트 사진 최대 4컷 폴라로이드 콜라주(방문 사진 → 장소 대표 사진 → 폴백 카드), 다녀온 곳 이름, `coco-places` 워터마크.
  - 외부 이미지는 `crossOrigin="anonymous"` 로 시도하고 CORS·실패 시 크림·코랄 폴백 카드 그래픽으로 그려 캔버스가 오염되지 않으므로 `PNG 저장`(파일 다운로드)과 `공유`(Web Share API, 파일 공유 미지원 시 다운로드)가 항상 동작합니다.
- **🌦️ 무료 날씨 배지 + 🧭 원터치 길찾기 (`src/lib/weather.ts`, `src/components/WeatherBadge.tsx`, `src/lib/mapLinks.ts`, `src/components/MapPicker.tsx`)**
  - 서버 함수 `/api/weather` 가 국내 좌표·오늘~+3일이면 **기상청 단기예보(동네예보)+초단기실황**으로, 4~16일 뒤·해외·기상청 오류면 **Open-Meteo 폴백**으로 좌표의 오늘/예정일(최대 16일) 날씨를 돌려주고, 상세 보기(`오늘 날씨`)와 나들이 코스 카드·각 장소(`코스 예정일`)에 `☁️ 흐림 지금 6° 최저 -6° ☔ 100%` 형태로 표시합니다. 배지에는 `data-weather-source="kma|open-meteo"` 가 붙습니다. 좌표 반올림(≈1.1km)·날짜 키로 메모리 + sessionStorage 30분 캐시(`coco_weather_v2:`)하고, 실패·지난 날짜·예보 범위 밖이면 배지만 조용히 숨깁니다.
  - `길찾기` 버튼(상세 보기 하단 · 코스 각 장소 · 룰렛 결과) → 카카오맵(`map.kakao.com/link/to/이름,위도,경도`) · 네이버지도(`map.naver.com/p/directions/-/경도,위도,이름,,/-/car`) · 티맵(`tmap://route?goalname=…&goalx=경도&goaly=위도`) · 구글지도(`google.com/maps/dir/?api=1&destination=위도,경도`) 4종 시트(`NaviPicker`). 좌표가 없으면 장소명 검색으로 엽니다.
- **🧭 나들이 코스 최단 동선 자동 정렬 (`src/lib/routeSort.ts`, `src/components/CoursesModal.tsx`)**
  - 코스 편집 `코스 순서`의 `최단 동선 정렬` 버튼(좌표 있는 장소 2곳 이상일 때), 코스 카드의 `최단 동선` 버튼으로 편집과 함께 열기.
  - 출발 기준 선택(`첫 번째 장소 출발` — 첫 장소 고정 / `현재 위치 출발`) 후 하버사인 거리 기반 Nearest-Neighbor + 2-opt 로 재배열하고 `정렬 전 → 정렬 후` 총 직선 이동 거리와 줄어든 거리를 안내합니다. 좌표 없는 장소는 맨 뒤에 둡니다.

## 🔔 공유방 웹 푸시 알림 (2026-12-31)

추가 비용 없이(Web Push + VAPID, 무료) 공유방에 새 소식이 올라오면 **같은 방의 다른 멤버들 기기**로 알림을 보냅니다.

- **알림 대상 (작성자 본인 제외 · 같은 방 멤버 중 알림이 켜진 기기에만)**
  1. 공유방에 **새 장소**가 담길 때 — 새 장소 담기, 내 장소→공유방 담기·가져오기, 다른 방으로 전달 (`kind: 'place'`)
  2. 공유방 장소에 **`여기 갈래?` 투표**(가고 싶어요/패스)를 새로 누르거나 바꿀 때 — 표 취소는 알리지 않음 (`kind: 'vote'`)
  3. 공유방에 **나들이 코스**를 새로 저장할 때 — 수정은 알리지 않음 (`kind: 'course'`)
- **알림 문구**는 서버가 만듭니다: 제목 `📍 🧸 키즈모임 · 새 장소`, 본문 `영준님이 「성주 카페 봄」을 담았어요`. 탭하면 `/?room=<방 id>` 로 들어와 그 공유방이 바로 열립니다(이미 앱이 열려 있으면 서비스 워커 메시지로 그 방을 엽니다).
- **켜고 끄기 (2026-12-31 추가)**: `내 정보` 시트의 `공유방 알림` 스위치(`myinfo-push-toggle`), `공유방` 화면 히어로 오른쪽의 작은 종(`rooms-push-toggle`). 알림 권한은 이 스위치·종을 누를 때만 묻습니다.
  - **아이폰**: iOS 16.4+ 에서 **Safari 공유 → 홈 화면에 추가**한 앱(PWA)에서 `공유방 알림`을 켜야 합니다. 일반 Safari 탭에서는 종 대신 "홈 화면에 추가한 앱에서 알림을 받을 수 있어요" 한 줄만 보입니다.
  - 로그아웃하면 그 계정에서 이 기기의 구독을 떼어 내고(알림이 로그아웃한 계정으로 가지 않음), 다시 로그인하면 그대로 다시 연결됩니다.
- **DB (`supabase/schema.sql` 13절)**: `public.push_subscriptions`(`id`, `user_id → auth.users`, `endpoint unique`, `p256dh`, `auth`, `user_agent`, `created_at`, `updated_at`) + RLS 4개(본인 행만 조회·수정·삭제) + `save_push_subscription(p_endpoint, p_p256dh, p_auth, p_user_agent)` RPC(SECURITY DEFINER — 같은 기기에서 다른 계정이 로그인해도 endpoint 행을 안전하게 넘겨받음). `grant select, insert, update, delete … to authenticated, service_role`.
- **서버 함수**
  - `POST /api/push-notify` (`api/push-notify.ts`): `Authorization: Bearer <access_token>` 검증(401) → `room_members` 로 요청자가 그 방 멤버인지 확인(403) → 같은 방 다른 멤버들의 `push_subscriptions` 조회 → `web-push` VAPID 병렬 발송 → 404/410 만료 구독 자동 삭제 → 8초 내 같은 알림 중복 방지. 실패해도 장소·투표·코스 저장은 막히지 않습니다(fire-and-forget).
  - `GET /api/push-config` (`api/push-config.ts`): VAPID 공개키와 `configured` 여부만 내려줍니다(비밀키 없음).
- **Service Worker (`public/sw.js`)**: 기존 `POST /share-target` 이미지 공유 핸들러는 그대로 두고, `push`(JSON payload → `showNotification`) · `notificationclick`(열린 창이 있으면 메시지로 방 열기, 없으면 `openWindow`) 리스너를 추가했습니다.
- **환경변수 (Vercel)**: `VITE_VAPID_PUBLIC_KEY`, `VAPID_PUBLIC_KEY`(공개키 — 비밀 아님), `VAPID_PRIVATE_KEY`(서버 전용 비밀키), `VAPID_SUBJECT`(예: `https://coco-places.vercel.app`). 키 쌍은 `npx web-push generate-vapid-keys` 로 만듭니다.
- **클라이언트 (`src/lib/push.ts`, `src/lib/usePush.ts`)**: 지원 여부·iOS 일반 Safari 감지·권한 상태, 켜기/끄기, 로그인·로그아웃 시 구독 연결/해제, `notifyRoomMembers({ roomId, kind, itemTitle, vote, stopCount })`.
