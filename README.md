# OMA-Browser

## v37 (0.37.0) — 메뉴 정리 (그룹 패널)

- 메뉴 28개를 탭·세션(9)·페이지 도구(9)·기록·북마크·다운로드(5)·브라우저·설정(5) 4그룹으로 묶어 오른쪽 작은 패널에 표시합니다(시안 안1). 기능·단축키는 전부 그대로이고 설정 선택은 넣지 않았습니다.
- 확인: 버전 `omabrowser-v37 · v0.37.0`. 메뉴를 열면 오른쪽에 그룹 패널이 나오고 항목 클릭이 이전과 같아야 합니다.

## v36 (0.36.0) — Ghostery 엔진 실드 (필터 목록 자동 업데이트)

- 실드 엔진을 Ghostery adblocker(@ghostery/adblocker-electron 2.20.7, MPL-2.0, 고지는 THIRD-PARTY-LICENSES.md)로 교체했습니다. 옛 자체 필터(filters.js·filters.json.gz)와 고정 cosmetic CSS는 제거했습니다.
- 필터 목록 15개: EasyList, EasyPrivacy, Peter Lowe 목록, uBlock filters, uBlock filters 2020~2025, Badware risks, Quick fixes, Resource abuse, Unbreak, Privacy + scriptlet/redirect resources. 오프라인 스냅샷(shield-lists/)을 동봉하고, 각 목록이 선언한 Expires(없으면 HTTP Cache-Control)가 지나면 자동 업데이트합니다. 고정 주기는 하드코딩하지 않았고, 만료 선언이 없는 연도별 목록은 앱 스냅샷으로 갱신됩니다. 업데이트 실패 시 옛 목록을 유지합니다.
- 엔진은 실드 첫 사용 때 직렬화 스냅샷/캐시에서 지연 로딩합니다(v35 메모리 최소화 유지, 실드 끄고 실행하면 로딩 안 함). 네트워크 차단 + cosmetic 요소 숨기기 + scriptlet이 동작하고, 실드 켜기/끄기·허용 도메인 사이트 일시정지·차단 수·개인 창 적용은 그대로입니다. 메인 프레임 이동은 차단하지 않습니다.
- 확인: 버전 `omabrowser-v36 · v0.36.0`. 실드 버튼을 누르면 Ghostery 엔진·목록 개수·갱신일이 보이고, 광고 요청 차단 수와 요소 숨김이 동작해야 합니다.

## v35 (0.35.0) — 메모리 최소화 (화면·메뉴·기능 변경 없음)

- 메모리 최소화. 화면·메뉴·기능 변경 없음: 설정 창은 필요할 때 만들고 닫으면 렌더러까지 해제(시작 때 숨은 창 없음), 북마크 창 렌더러는 열려 있을 때만 존재, 세션/OneTab 복원은 마지막 탭만 열고 나머지는 휴면 상태로 만들어 누를 때 열림, 필터 목록은 실드 첫 사용 때 로딩하고 URL 패턴 정규식은 필요할 때만 컴파일, BackForwardCache 끔(뒤로 가면 다시 로딩), 실드 개수는 이벤트 방식(10초 폴링 제거), 탭/개인 창 닫을 때 차단 수·개인 세션 정리, 파비콘 지연/비동기 디코딩. 1.5GB 단계 보호와 최대 실행 탭·유휴 휴면 설정은 그대로.
- 확인: 버전 `omabrowser-v35 · v0.35.0`. 설정 창을 닫았다 다시 열면 같은 화면이 나와야 하고, 북마크 창을 닫으면 그 렌더러가 사라져야 하며, 세션/OneTab 복원 시 마지막 탭만 바로 열리고 나머지는 휴면 탭으로 보여야 합니다. 뒤로 가기는 얼려 둔 페이지를 꺼내는 대신 다시 로딩합니다.

## v34 (0.34.0) — 메뉴·기능 전부 복원 (v31 단순 재작성이 버린 것 되살림)

- v31에서 실행을 고치려고 단순하게 다시 만들면서 메뉴·uBlock 실드 화면·OneTab·세션·설정이 빠졌습니다. v34는 v30 전체 기능으로 되돌렸습니다: uBlock 방식 필터(도메인 99,498개·URL 패턴·예외, 요소 숨기기+선택, 추가 차단/허용), ☰ 메뉴 전부(북마크 목록/전체 북마크/OneTab/세션/휴면/요소 숨기기/닫은 탭 복원/음소거/스크린샷/PDF/인쇄/번역/PiP/전체화면/확대 초기화/확장 폴더/개발자도구/다운로드/설정/시작 화면), 북마크 드롭다운+왼쪽 북마크 창, 고정/휴면/읽기/다크, 다운로드 일시정지/재개/취소, 개인 창, 기록, 설정, 테마 23개(탭 줄 오른쪽), 메모리 보호.
- 아이콘은 처음 준 깔끔한 선 아이콘(v23) 그대로입니다. 기록·개인 창·실드 버튼도 상단 아이콘 줄에 보이게 넣었고, 실드 버튼/실드 표시를 누르면 필터 수·차단 수·켜기/끄기·요소 숨기기·설정이 나옵니다.
- v32 실행 수정(런처가 실제 실행 파일을 찾고 .deb를 스스로 풀어 실행)과 실행 파일 이름 `oma-browser`는 유지했습니다. v31~v33에서 저장한 북마크·기록·테마·북마크 창 상태는 처음 한 번 자동으로 합칩니다.
- 확인: 버전 `omabrowser-v34 · v0.34.0`, 상단 아이콘 줄, ☰ 메뉴.
- **v33 이하 빌드 금지.**

## v30 (0.30.0) — 빌드해도 옛 화면이 나오던 문제 수정 (설치·실행 경로 전부)

- **설치 스크립트가 실행 중인 옛 복사본을 종료합니다.** 옛 복사본이 단일 실행 잠금을 쥐고 있으면 새 실행은 옛 창만 앞으로 가져옵니다. `build-deb.sh --install`, `build-appimage.sh --install`, .deb post-install 전부 옛 복사본을 끝내고 설치합니다.
- **메뉴/자동시작 항목 전부 교체**: `bufflobrowser.desktop`만이 아니라 옛 복사본(옛 AppImage, 다른 설치 폴더)을 가리키는 모든 `.desktop` 항목을 새 설치본으로 바꿉니다. `~/.local/opt` 아래 옛 AppImage는 전부 `.old-pre-v30`으로 치웁니다.
- **설치본 버전 검증**: 설치 후 `app.asar` 안에 이번 버전 표기가 있는지 확인하고, 없으면 빌드를 실패로 멈춥니다(옛 파일이 섞인 채 조용히 설치되지 않음).
- **프로필 폴더 고정**: 프로필(userData) 경로를 `~/.config/OMA-Browser`로 고정해 설치 방식이 달라도 잠금이 하나입니다. 옛 프로필 폴더로 실행 중인 복사본은 새 실행이 종료시킵니다.
- **인수인계 대기**: 옛 복사본을 종료할 때 실제로 죽을 때까지 기다리고(안 죽으면 SIGKILL), 그 뒤에 새 버전이 뜹니다. AppImage를 같은 경로에 덮어 설치한 경우도 파일 시간으로 감지합니다.
- 테마 23개·왼쪽 북마크 창은 v29 그대로입니다.
- 확인: 버전 `omabrowser-v30 · v0.30.0`, 탭 줄 오른쪽 테마 선택, 왼쪽 북마크 창.
- **v29 이하 빌드 금지.**

## v29 (0.29.0) — 원래 테마 전부 복원 + 새 테마 20개, 테마 선택 표시

- **원래 테마 3개 전부 되살렸습니다**: 카페 카라멜(기본)·다크그린·밝은. v28에서 바꿨던 파랑·청록 색을 원래 색으로 되돌렸습니다(탭·새 탭·설정·개인 창 전부).
- **새 테마 20개 추가**: 미드나잇·포레스트·라벤더·그래파이트·선셋·라떼·솔라·허니·새벽·민트·오션·체리·포도·모카·스카이·로즈·올리브·코랄·인디고·모노. 원래 3개와 합쳐 총 23개입니다.
- **테마 선택이 화면에 보입니다**: 탭 줄 오른쪽에 `테마 [카페 카라멜 ▾]` 선택이 항상 떠 있고, 바꾸면 바로 적용·저장됩니다. 설정 창의 테마 버튼도 그대로입니다.
- **왼쪽 북마크 창(사이드바)**: 북마크 목록이 왼쪽에 나오고, 검색·클릭 열기(Ctrl+클릭 새 탭)·삭제가 됩니다. 오른쪽 경계를 끌면 너비가 바뀌고(160~480px), 도구줄 `북마크창` 버튼이나 창 안 ✕로 열었다 닫았다 합니다. 너비와 열림 상태는 저장됩니다.
- **소(버팔로) 로고는 없앤 채** 유지했습니다. 새 로고 색만 원래 테마 색(카라멜·초록)으로 맞췄습니다.
- 확인: 버전 `omabrowser-v29 · v0.29.0`, 탭 줄 오른쪽 테마 선택.
- **v28 이하 빌드 금지.**

## v28 (0.28.0) — 새 디자인 (소 로고 제거, 아이콘 새로 제작)

- 소(버팔로) 로고를 없애고 궤도 로고와 앱 아이콘을 새로 만들었습니다. (색 교체는 v29에서 원래 테마로 되돌렸습니다.)

## v27 (0.27.0) — 빌드해도 옛 화면 그대로이던 문제 수정 (실행 중 옛 복사본이 새 실행을 막음)

- **원인**: 새 버전을 빌드·설치해도 화면이 옛 버전(v0.21, 이모지 아이콘, 2048MB)이었습니다. 실행 중인 옛 복사본이 단일 실행 잠금(single-instance lock)을 쥐고 있어, 새 실행 파일은 뜨자마자 종료되고 옛 창만 앞으로 왔습니다. 창을 닫아도 프로세스가 살아 있거나, 실행 중인 복사본 위에 새 버전을 덮어 설치하면 이렇게 됩니다. 또 메뉴 항목(`~/.local/share/applications/bufflobrowser.desktop`)이 옛 AppImage 설치본(`~/.local/opt/bufflobrowser/OMA-Browser.AppImage`)을 가리키면, .deb를 새로 설치해도 메뉴는 옛것을 실행합니다.
- **수정**:
  - 새 실행이 잠금을 못 잡으면 잠금을 쥔 프로세스를 검사합니다. 다른 설치 경로이거나, 기록된 버전이 더 옛것이거나, 설치 파일보다 오래된 프로세스면 그 복사본을 종료하고 새 버전이 이어받습니다. 같은 설치본 재실행은 기존처럼 창만 앞으로 가져옵니다. 창이 닫힌 상태로 프로세스만 살아 있을 때 재실행하면 새 창을 엽니다.
  - .deb 설치 후 스크립트(`build/after-install.sh`)가 옛 AppImage를 가리키는 사용자 데스크톱 항목을 `/usr/bin/oma-browser`로 고치고, 옛 AppImage는 `.old-pre-v27`로 치웁니다.
  - AppImage 설치 경로를 .deb 설치와 같은 `~/.local/opt/OMA-Browser`로 통일하고, 두 설치 스크립트 모두 옛 AppImage를 치우고 `~/.local/bin` 링크를 새로 겁니다.
- 확인: 버전 `omabrowser-v27 · v0.27.0`, 메모리 표시 `…MB / 1536MB`. 옛 창을 안 닫고 실행해도 새 화면이 떠야 합니다.
- **v26 이하 빌드 금지.**

## v26 (0.26.0) — 빌드하면 옛 버전 화면이 나오던 문제 수정

- **원인**: 버전 메타데이터가 옛 값에 멈춰 있었습니다. `omabrowser-studio.json`의 latest가 v21, `sw-register.json`과 `package-lock.json`이 0.21.0이라 빌드 도구가 현재 버전을 v21로 인식했습니다. 또 zip 안 파일 시간이 옛 날짜라 고정 빌드 폴더에 rsync할 때 바뀐 파일이 건너뛰어져 옛 화면 파일이 섞일 수 있었습니다(위 v0.21 / 아래 v0.19처럼 섞여 표시).
- **수정**: 메타데이터 전부 v26으로 맞추고, 앱 버전은 `package.json` 한 곳에서만 읽습니다. 빌드 스크립트는 시작할 때 `check-version.sh`로 모든 버전 표기가 일치하는지 검사해 어긋나면 빌드를 멈추고, `dist/`를 비운 뒤 이번 버전 파일명으로만 산출물을 찾습니다(옛 .deb/AppImage를 집지 않음). zip 파일 시간도 새로 찍어 rsync가 옛 파일을 남기지 않게 했습니다.
- 확인: 버전 `omabrowser-v26 · v0.26.0`, 메모리 표시 `…MB / 1536MB`.
- **v25 이하 빌드 금지.** 이미 옛 OMA-Browser 창이 떠 있으면 새 실행이 그 창을 앞으로 가져오므로, 빌드 후에는 옛 창을 닫고 다시 여세요.

## v25 (0.25.0) — .deb 안에 usr/bin 실행 파일 포함

- **원인**: electron-builder .deb는 앱을 `/opt/OMA-Browser/`에 넣고 `/usr/bin` 심링크는 설치 후 스크립트에서만 만들어서, .deb 파일 안에는 `usr/bin` 실행 파일이 없었습니다. 그래서 빌드 도구가 ".deb 안 usr/bin 실행 파일을 못 찾았어요"로 실행에 실패했습니다.
- **수정**: `build/oma-browser`, `build/bufflobrowser` 런처를 `deb.fpm` 파일 매핑으로 패키지에 직접 넣어 `.deb` 안에 `/usr/bin/oma-browser`와 `/usr/bin/bufflobrowser`가 들어가게 했습니다. 둘 다 `/opt/OMA-Browser/bufflobrowser`를 실행합니다.
- 확인: 버전 `omabrowser-v25 · v0.25.0`.

## v24 (0.24.0) — 실행하다 죽는 문제 수정 + 로그 파일

- **죽으면 이유가 남습니다**: 시작 단계, 필터 로딩, 메모리 보호 단계 변화, 탭/GPU/자식 프로세스 종료, 잡히지 않은 오류, 종료 이유를 `~/.local/state/oma-browser/oma-browser.log`에 기록합니다 (`OMA_BROWSER_LOG`로 경로 변경 가능, 1MB 넘으면 `.old`로 회전). 오류로 종료할 때는 로그 경로와 함께 오류 창도 띄웁니다.
- **AppImage 실행 경로**: AppImage는 nosuid로 마운트돼 Chromium 샌드박스 헬퍼가 돌 수 없고, 사용자 네임스페이스를 제한하는 배포판(Ubuntu AppArmor 등)에서는 창도 오류도 없이 즉시 죽었습니다. AppImage 데스크톱 항목과 설치 스크립트, `build-fast.sh`에 `--no-sandbox`를 넣었습니다. .deb 빌드는 샌드박스를 유지합니다.
- **메모리 보호 오작동 수정**: 시스템 여유 메모리를 `os.freemem()`(Linux의 MemFree, 캐시 때문에 평소에도 거의 0)으로 읽어 보호 단계 2~3이 상시 켜져 배경 탭이 계속 휴면되고 캐시가 매분 지워졌습니다. `/proc/meminfo`의 MemAvailable로 바꿨고, 캐시 비우기는 5분에 한 번으로 줄였습니다. 단계 3에서 고정 탭도 실제로 휴면됩니다(이전에는 후보에만 있고 휴면이 거부됐습니다).
- **시작 코드 방어**: 필터 파일이 없거나 깨져도 내장 차단 목록으로 계속 실행됩니다. 부팅 단계마다 실패를 기록하고, 창이 안 열리면 오류 창을 띄웁니다. 이미 실행 중인 복사본이 잠금을 잡고 있어 새 실행이 바로 종료되는 경우도 로그에 남습니다.
- **GPU 크래시**: GPU 프로세스가 3번 죽으면 `--disable-gpu`로 한 번 다시 실행합니다. 렌더러 힙 상한은 384MB에서 512MB로 되돌렸습니다(무거운 페이지에서 탭이 죽는 것 방지). 도구줄(셸) 렌더러가 죽으면 자동 복구합니다.
- 확인: 버전 `omabrowser-v24 · v0.24.0`. 또 죽으면 `~/.local/state/oma-browser/oma-browser.log` 마지막 줄들을 보세요.
- AppImage를 메뉴가 아니라 파일로 직접 실행할 때는 `./OMA-Browser-0.24.0.AppImage --no-sandbox`처럼 옵션을 붙이세요(메뉴 실행은 자동으로 붙습니다).

## v23 (0.23.0) — clean line icons + staged memory guard

- **디자인·아이콘**: 이모지 아이콘을 전부 가는 선 아이콘(SVG)으로 바꿨습니다. 탭·주소창·실드 배지·도구줄·설정·개인 창 색과 간격을 정리했습니다. 테마 3개(카페·다크·라이트) 유지.
- **메모리 제한이 차도 다운되지 않게**: 1.5GB는 강제 종료선이 아니라 단계별 보호선입니다. 75%(약 1.15GB)에서 오래된 배경 탭부터 휴면, 85%에서 HTTP 캐시 비우기+추가 휴면, 95%에서 고정·소리 나는 배경 탭까지 전부 휴면합니다. 시스템 여유 메모리가 10%/5% 아래로 떨어져도 같은 단계가 작동합니다. 현재 탭은 절대 휴면하지 않고, 새 탭을 열 때도 먼저 배경 탭을 비웁니다. 휴면한 탭은 누르면 다시 열립니다.
- 확인: 버전 `omabrowser-v23 · v0.23.0`, 탭을 많이 열면 메모리 표시 옆에 보호 단계가 뜨고 배경 탭이 휴면되는지 보세요.

## v22 (0.22.0) — uBlock-style filter + redesign + lower memory

- **광고·추적 차단 (uBlock Origin 방식)**: EasyList + EasyPrivacy + uBlock 필터 목록을 내장했습니다. 도메인 규칙 99,498개, 예외 규칙 586개, URL 패턴 3,296개를 네트워크 수준에서 막습니다. 목록 출처: easylist.to / uBlockOrigin uAssets (각 목록 라이선스 적용).
- **디자인**: 둥근 주소창(알약 모양), 그림자 있는 활성 탭, 테두리 없는 도구 버튼, 부드러운 색으로 바꿨습니다. 테마 3개(카페·다크·라이트) 유지.
- **메모리 절감**: 상한 2GB → 1.5GB, 렌더러 힙 512→384MB, 렌더러 프로세스 6→4개, 디스크 캐시 256→128MB, 미디어 캐시 64→32MB, 기본 최대 실행 탭 8→5개, 유휴 휴면 15→10분.
- 확인: 버전 `omabrowser-v22 · v0.22.0`, 광고 많은 사이트에서 🛡 숫자가 늘어나는지 보세요.


## v21 (0.21.0) — latest engine + 2GB memory budget (build v21 only; v20 and older do not build)

- Engine: Electron 35 → **45 (latest)**, so Chromium is current; sites behave like current Chrome.
- **Memory 2GB budget**: renderer heap/process/cache caps, live memory display in the tab strip (`🧠 MB / 2048MB`), oldest background tabs auto-suspend over ~1.8GB (active/pinned/audible tabs are never suspended), default max live tabs 8, idle suspend 15 min. A crashed tab recovers/suspends alone — the app does not die with it.
- Added: closed-tab restore (Ctrl+Shift+T), tab mute + audible icon, per-site zoom remembered, screenshot PNG, save PDF, print (Ctrl+P), PiP, fullscreen (F11), page translate, view-source, DevTools (Ctrl+Shift+I), download pause/resume/cancel, site permission prompts (remembered per site), certificate-error prompt, unpacked extension folder loading (☰ menu).
- Still no Widevine DRM (Netflix etc. may not play), no sync. Extensions are unpacked-folder only, no Web Store.
- Check: bottom/tab-strip version `omabrowser-v21 · v0.21.0` (stale 0.17 display fixed), memory readout appears, open many heavy tabs and watch background tabs suspend instead of the app dying.
- 엔진 최신화(Electron 45), 메모리 2GB 상한(자동 휴면·표시), 탭 크래시 복구, 닫은 탭 복원, 음소거, 사이트별 확대 기억, 스크린샷/PDF/인쇄/PiP/전체화면/번역, 다운로드 일시정지·이어받기·취소, 권한 묻기, 확장 폴더 불러오기.

## v19 (0.19.0) — Electron .deb build fix (do not build v18 or older)

- `./build-deb.sh --install` builds the Ubuntu .deb with electron-builder and installs it under `~/.local` (no sudo). Studio batch main build uses this for Electron apps.
- Check: bottom version `omabrowser-v19 · v0.19.0`.

## v17 (0.18.0) — common progress status

- Common progress status (Electron/Chromium): the shell download toast now shows the current file, % + bar and received/total while downloading (indeterminate + count when the total is unknown), a completion notice with close button, and a failure notice that stays until closed. The downloads button shows active count + %, each downloads-list row has a bar, and bookmark import/export/dedup, bookmark-all, session save, suspend-others and open-folder-bookmarks show progress/completion/error in the settings window. Tabs, Shield, sessions and settings unchanged.
- 공통 진행 상태창(Electron/Chromium): 다운로드 토스트에 현재 파일·%·막대·받은 양/전체(전체를 모르면 indeterminate+개수), 닫기 버튼 있는 완료 알림, 닫을 때까지 남는 실패 알림이 나옵니다. 다운로드 버튼에 진행 개수+%, 다운로드 목록 행마다 막대가 생기고, 설정 창의 북마크 가져오기/내보내기/중복 정리·탭 전체 북마크·세션 저장·다른 탭 휴면·폴더 북마크 열기도 진행/완료/실패를 표시합니다. 탭·실드·세션·설정은 그대로입니다.
- Check: bottom version `omabrowser-v18 · v0.18.0`; start a long task and watch the status card, then its completion notice; force a failure (bad path/URL) and check the error notice stays until closed.

A Linux browser with tabs, OneTab, sessions, Shield and private windows.
**Chromium (Electron) engine since v15.**

## v16 (0.16.0) — downloads really land in the Downloads folder

- **Download location fixed.** When the XDG download folder was not
  configured, Electron reported the home folder as the download
  folder, so v15 files landed in `~/` and looked lost. v16 resolves
  the real folder: Settings choice first, then
  `~/.config/user-dirs.dirs`, then an existing `~/다운로드` or
  `~/Downloads`.
- **Downloads list**: the ⬇ toolbar button shows progress and
  finished files (open file / show in folder), the toast opens the
  list, right-click a link → "Save link as…", and a blank tab left
  by a `target=_blank` download link closes itself.
- **Address autocomplete**: typing in the address bar (or focusing
  it empty) suggests history + bookmarks; ↑/↓ + Enter, Tab
  completes the host, Esc closes. The new-tab search box suggests
  the same way.
- **Chromium version shown**: tab strip shows
  `v0.16.0 · Chromium 134` (full Chromium/Electron/Node versions on
  hover and in Settings), and the default user agent now matches
  the real engine version.
- **Download settings** (⚙ Settings): download folder picker /
  reset to default / open, and "ask where to save each file".
- **One instance**: launching again focuses the running window and
  opens the passed URL as a tab.

Build / run:

```bash
unzip bufflobrowser-261223-v17.zip
cd bufflobrowser
./build-appimage.sh --install-deps --install
```

Close any old OMA-Browser window before launching the new build.
Version is at the bottom-right (`omabrowser-v18 · v0.18.0 · Chromium …`),
in the tab strip, and in Settings. English by default; Korean in the
top-right language button.

---

# OMA-Browser (한국어)

탭·OneTab·세션·실드·개인 창이 있는 리눅스 브라우저입니다.
**v15부터 Chromium(Electron) 엔진입니다.**

## v16 (0.16.0) — 다운로드가 실제 다운로드 폴더에 저장됩니다

- **다운로드 위치 수정.** XDG 다운로드 폴더 설정이 없으면 Electron이
  홈 폴더를 다운로드 폴더로 알려줘서 v15 파일이 `~/`에 떨어져
  안 받은 것처럼 보였습니다. v16은 설정한 폴더 → 
  `~/.config/user-dirs.dirs` → 기존 `~/다운로드`/`~/Downloads`
  순서로 실제 폴더를 찾습니다.
- **다운로드 목록**: 도구줄 ⬇ 버튼에서 진행률과 완료 파일을 보고
  열기/폴더에서 보기가 됩니다. 알림을 누르면 목록이 열리고,
  링크 우클릭 "링크 저장"이 생겼으며, 새 창으로 열리는 다운로드
  링크가 남기던 빈 탭은 스스로 닫힙니다.
- **주소 자동완성**: 주소창에 입력하거나 빈 주소창을 누르면
  히스토리·북마크 후보가 뜹니다. 방향키+Enter, Tab은 호스트 완성,
  Esc는 닫기입니다. 새 탭 검색칸도 같은 후보를 씁니다.
- **Chromium 버전 표시**: 탭 줄에 `v0.16.0 · Chromium 134`로
  나오고, 마우스를 올리거나 설정에서 전체 Chromium/Electron/Node
  버전을 봅니다. 기본 사용자 에이전트도 실제 엔진 버전에 맞췄습니다.
- **다운로드 설정**(⚙ 설정): 다운로드 폴더 선택/기본값/열기,
  파일마다 저장 위치 묻기.
- **한 개만 실행**: 다시 실행하면 기존 창이 앞으로 오고 전달된
  주소가 새 탭으로 열립니다.

빌드 / 실행:

```bash
unzip bufflobrowser-261223-v17.zip
cd bufflobrowser
./build-appimage.sh --install-deps --install
```

새 빌드를 실행하기 전에 옛 OMA-Browser 창을 닫으세요.
버전은 오른쪽 아래(`omabrowser-v18 · v0.18.0 · Chromium …`), 탭 줄,
설정에 나옵니다.

---

# OMA-Browser (한국어)

탭·OneTab·세션·실드·개인 창이 있는 리눅스 브라우저입니다.
**v15에서 엔진을 Chromium(Electron)으로 바꿨습니다.**

## v15 (0.15.0) — Chromium 엔진, 다운로드 수정

- **엔진: WebKitGTK → Chromium.** v14 이하는 Tauri + 시스템 WebKitGTK였고,
  다운로드 핸들러가 없어 다운로드가 조용히 안 됐고 무거운 페이지 로딩이
  느렸습니다. v15는 화면·설정·새 탭과 기능은 그대로 두고 Chromium으로
  렌더링해서 사이트·영상·다운로드가 크롬처럼 동작합니다.
- **다운로드 됩니다**: 다운로드 폴더(XDG)에 저장되고, 같은 이름은
  `이름 (1).확장자`로 피하며, 도구줄에 다운로드 중/완료/실패 알림이
  뜹니다. 우클릭 이미지/페이지 저장, ☰ 메뉴 다운로드 폴더 열기도 됩니다.
  북마크 내보내기도 같은 경로로 저장되고 저장 위치를 알려줍니다.
- **실드가 네트워크 수준**이 됐습니다(Chromium `webRequest`). 막은
  광고/추적 요청은 아예 불러오지 않습니다. 사용자 차단·허용 목록,
  광고 요소 숨기기, 요소 선택도 그대로입니다.
- **껍데기가 가벼워졌습니다**: 2.5초 실드 조회 + 3초 전체 새로고침 폴링을
  없애고, 같은 탭 목록 재렌더를 건너뛰고, 파비콘은 지연/캐시하며,
  숨은 탭은 백그라운드 제한을 받고 보이는 탭만 크기를 바꿉니다.
- **v14에서 유지**: BuffloZip v25 아이콘·폰트 사이즈, 마우스오버 툴팁,
  메뉴 앞 프로그램 이름 없음, 탭/OneTab/세션/고정/휴면, 북마크
  드롭다운, 개인 창(메모리 프로필), 단축키, 카페 카라멜 기본 테마.
- **솔직한 대가**: AppImage에 Chromium이 들어가 약 150–250MB가 되고,
  Electron 보안 업데이트가 나오면 다시 빌드해야 합니다. DRM 영상
  (넷플릭스 등)은 Widevine 라이선스가 없어 여전히 안 될 수 있습니다.
  v14 WebKit 데이터(북마크·설정)는 자동 이전되지 않으니, v14에서
  북마크 HTML로 내보내 여기서 가져오세요. 그래픽 드라이버가 말썽이면
  `BUFFLO_DISABLE_GPU=1`로 GPU 가속을 끌 수 있습니다.

## 빌드 / 실행

```bash
unzip bufflobrowser-261223-v17.zip
cd bufflobrowser
./build-appimage.sh --install-deps --install
```

패키징 없이 빠른 테스트는 `./build-fast.sh`입니다(Node.js 20+ / npm 필요).
버전은 오른쪽 아래(`omabrowser-v18 · v0.18.0`), 탭 줄, 개인 창
도구줄에 표시됩니다. 기본 영어, 오른쪽 위 버튼으로 한국어 전환.
