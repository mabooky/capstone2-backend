# 현재 상태

갱신일: 2026-12-08. 블랙리스트, 카탈로그 설정 저장·복원, v5 곡 데이터 전환, `Library` 통합, 곡 검색 순위 개선까지 구현해 `main`에 커밋했다.
API 명세는 v20261208이다. 자동화된 테스트는 현재 없으며, 학부 캡스톤 일정상 필요해질 때 작성하기로 했다.

## 구현 상태

| 영역 | 현재 동작 |
|---|---|
| 곡 라이브러리 | 시작 시 `tracks_v5`, `albums_v5`, `artists_v5` 전체를 읽어 `Library`로 메모리에 올린다. 곡 조회·검색, 앨범·아티스트 조회 제공 |
| 카탈로그 | 기준곡·범위 방식, 블랙리스트(곡·아티스트), `randomSeed` 점수 기반 추출, 결과는 재생 수 순. 미리보기 제공 |
| 카탈로그 설정 저장 | `stores.catalog_config`에 저장하고 시작 시 복원. 형식이 맞지 않거나 기준곡이 없거나 블랙리스트에 걸리면 그 매장만 설정 없이 시작. 블랙리스트의 없는 곡·아티스트는 무시 |
| 매장 서비스 | 대기열·신청 제한·쿨타임·재생 보고·자동 선곡·매장별 관리자 세션. 메모리 상태 |
| 고객 | 카카오 로그인·30일 세션, 신청 이력 조회, 재생 중인 곡 평가(저장·취소) |
| 검색 | 곡·아티스트·앨범 검색(칩별 엔드포인트)과 아티스트·앨범 상세(참여 곡·수록곡을 재생 수 순으로 나누어 반환). 일치 단계 순위와 인기도(재생 수, 월간 청취자 수, 앨범 대표곡 재생 수) 순 정렬, NFKC·소문자·공백 정규화 |
| 공개 API | `/api/stores/:storeId` 아래 GET `/`, `/catalog/config`, `/catalog`, `/search`, `/search/artists`, `/search/albums`, `/artists/:id`, `/albums/:id`, `/state`, `/me`, POST `/queue`, PUT·DELETE `/ratings/:id` |
| 관리자 API | POST `/admin/login`, PUT `/admin/catalog/config`, POST `/admin/catalog/preview`, GET `/admin/fallback-track`, PUT `/admin/now-playing`, DELETE `/admin/queue/:queueId` |
| 계정 API | POST `/api/auth/kakao/login`, `/api/auth/logout`, GET `/api/me/requests`, GET `/api/health` |

## 검증 상태

- 코드 변경마다 `tsc --noEmit`(필요 시 `pnpm build`)을 통과시켰다.
- 블랙리스트, `Catalog` 정리, `Library` 통합은 DB 없이 합성 데이터로 결과를 확인했다.
- 곡·아티스트·앨범 검색 순위는 프로덕션 DB의 v5 데이터를 읽기만 하여 확인했다(곡 `NEON`, `newjeans`, `IVE`, 아티스트 `new`, `ive`, `neon`, 앨범 `get up`, `ditto`, `love dive`). 아티스트 상세의 곡 목록도 같은 방식으로 확인했다(IVE 137곡, 피처링 1곡 포함). 앨범 상세도 확인했다(NewJeans 2nd EP 'Get Up' 6곡, 수록곡 0곡인 앨범 285개, 최대 224곡).
- 블랙리스트와 카탈로그 설정 저장·복원은 사용자가 프로덕션 DB 마이그레이션·배포 후 동작을 확인했다.
- v5 전환 이후의 변경(`previewUrl`, 카탈로그·검색 정렬, `Library` 통합)은 배포 후 실제 API로 확인하지 않았다.
- 자동화된 단위·HTTP 테스트는 없다. 과거 `src/music` 테스트는 코드와 함께 제거되었다.

## 판단 대기와 알려진 문제

- **같은 곡의 여러 버전:** 검색 결과에 곡 ID가 다른 같은 곡(Ditto, Super Shy 등)이 따로 나온다. 데이터 쪽에서 정할 문제다.
- **v3, v4 테이블:** 서버는 쓰지 않지만 DB와 `schema.sql`에 남아 있다.
- **장르 블랙리스트, 전화번호 인증:** 데이터·정책이 정해지지 않아 구현하지 않았다.

## 보존 상태

- 브랜치 `feature/backend-mvp`, 원격 `archive/music-research-20261027`, `feature/music-db`와 stash `stash@{0}`(M1 작업물)를 보존한다.
- 과거 백업 `C:\Backups\capstone2\20261109-173314`의 기록은 이전 문서를 따른다. 이번 갱신에서 다시 확인하지 않았다.

## 다음 행동

- PLAN의 다음 단계는 모두 끝났다. 보류 항목은 필요해질 때 다룬다.
