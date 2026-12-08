# 스마트 주크박스 MVP — API 명세 (v20261208)

이 문서는 Frontend 개발을 위한 API 계약서입니다. 모든 엔드포인트, 데이터 타입, 에러 코드, 예시 응답을 이 문서 하나에서 확인할 수 있습니다.



## 1. 공통 규칙

| 항목 | 내용 |
|---|---|
| Base URL | `https://capstone2-backend-production.up.railway.app/api/stores/:storeId`. `:storeId`는 매장(테넌트)의 식별자이며, 매장을 등록할 때 서버가 무작위로 만든 8자 문자열입니다. 등록되지 않은 `storeId`로 요청하면 404 Not Found(`STORE_NOT_FOUND`)가 반환됩니다. |
| 매장별 독립 동작 | 카탈로그 설정(영역, 블랙리스트), 대기열, 재생 상태, 곡 재생 기록, 곡 평가, 관리자 세션, 관리자 비밀번호는 모두 매장(`storeId`)별로 독립적으로 동작합니다. 한 매장의 요청은 다른 매장의 상태에 영향을 주지 않습니다. |
| 계정 API 경로 | 로그인과 사용자 관련 API(`/api/auth/*`, `/api/me/*`)는 매장과 무관하므로 `https://capstone2-backend-production.up.railway.app/api` 아래에 있습니다. `/api/stores/:storeId` 아래가 아닙니다. |
| Content-Type | `application/json` |
| 좌표 | 모든 `valence`, `arousal` 값은 **[-1, 1]** 범위입니다. 클라이언트에서 별도의 변환을 수행할 필요가 없습니다. |
| 고객 인증 | 고객은 카카오 로그인으로 인증합니다. 로그인하면 서버가 세션 토큰을 발급하며, 로그인이 필요하거나 로그인 여부를 확인하는 엔드포인트에 `Authorization: Bearer <세션 토큰>` 헤더로 전달합니다. 세션은 발급 후 30일 동안 유효하며 활동해도 연장되지 않습니다. 로그인 방법은 4절을 참고해 주십시오. |
| 관리자 인증 | `POST /admin/login`으로 발급받은 토큰을 `Authorization: Bearer <token>` 헤더로 전달합니다. `/admin/login`을 제외한 모든 `/admin/*` 요청에 필요하며, 토큰이 없거나 유효하지 않으면 401 Unauthorized(`UNAUTHORIZED`)가 반환됩니다. 관리자 세션은 매장별로 하나만 유효하며, 같은 매장에서 새로 로그인하면 이전 토큰은 무효가 됩니다. 관리자 토큰과 고객 세션 토큰은 서로 다른 토큰이며 같은 `Authorization` 헤더를 사용하지만, `/admin/*` 경로에서만 관리자 토큰으로 해석됩니다. 공개 API에는 관리자 토큰을 보내지 않아도 됩니다. |
| 폴링 | 고객 화면과 관리자 화면 모두 `GET /state`를 **2초 간격**으로 호출합니다. WebSocket은 사용하지 않습니다. |
| 시간 단위 | 모든 시각은 Unix epoch **밀리초**이며, `duration` 또한 **밀리초** 단위입니다. |
| 헬스체크 | `GET /api/health` (`storeId` 없음) → `{ "status": "ok", "timestamp": 1761650000000 }` |



## 2. 데이터 타입

```ts
type RequestStatus =
  | 'available'         // 현재 카탈로그에 있으며 신청 가능
  | 'blacklisted'       // 점주가 이 매장에서 제외한 곡 (검색 결과에서만 반환)
  | 'out-of-catalog'    // 현재 카탈로그에 없는 곡 (검색 결과에서만 반환)
  | 'already-queued'    // 이미 대기열에 있음
  | 'now-playing'       // 현재 재생 중
  | 'recently-played';  // 재생 시작 후 30분 이내 (곡 쿨타임)

type Track = {
  id: string;              // Spotify Track ID (22자). 곡의 유일한 식별자입니다.
  title: string;
  artist: string;          // 참여 아티스트 이름을 ', '로 이은 표시용 문자열
  artistIds: string[];     // Spotify 아티스트 ID. artist와 같은 순서
  duration: number;        // ms
  playCount: number;       // Spotify 누적 재생 수. 값이 없는 곡은 0
  albumId: string;         // Spotify 앨범 ID
  albumThumbUrl: string | null;  // 64픽셀 앨범 커버. 없으면 null
  previewUrl: string;      // 30초 미리듣기 MP3 URL
  valence: number;         // [-1, 1]
  arousal: number;         // [-1, 1] 이름은 arousal이지만 값은 Energy입니다.
};

type Album = {
  id: string;              // Spotify 앨범 ID (22자). 앨범의 유일한 식별자이며 Track.albumId의 값과 같습니다.
  name: string;
  type: 'album' | 'single' | 'ep' | 'compilation';
  artist: string;          // 앨범 아티스트 이름을 ', '로 이은 표시용 문자열
  artistIds: string[];     // Spotify 아티스트 ID. artist와 같은 순서
  releaseDate: string;     // 발매일 'YYYY-MM-DD'
  coverUrl640: string;     // 가로 640픽셀 앨범 커버
  coverUrl300: string;     // 가로 300픽셀 앨범 커버
  coverUrl64: string;      // 가로 64픽셀 앨범 커버. Track.albumThumbUrl과 같은 이미지입니다.
};

type Artist = {
  id: string;                      // Spotify 아티스트 ID (22자). 아티스트의 유일한 식별자이며 Track.artistIds의 값과 같습니다.
  name: string;
  // 프로필 사진입니다. 세 크기가 모두 없거나 640픽셀만 있는 아티스트가 있으며, 640픽셀만 있을 때 그 이미지는 앨범 커버일 수 있습니다.
  // 필요한 크기가 없으면 다른 크기를 대신 사용하고, 모두 없으면 기본 이미지를 표시해 주십시오.
  imageUrl640: string | null;      // 가로 640픽셀. 없으면 null
  imageUrl320: string | null;      // 가로 320픽셀. 없으면 null
  imageUrl160: string | null;      // 가로 160픽셀. 없으면 null
  monthlyListeners: number | null; // Spotify 월간 청취자 수. 값이 없으면 null
};

// 매장 응답에 포함되는 곡입니다. 곡 자체(Track)에 매장과 사용자라는 맥락에서 정해지는 값을 붙인 것입니다.
type TrackWithContext = Track & {
  requestStatus: RequestStatus;   // 이 매장에서의 신청 상태
  myRating: 1 | -1 | 0 | null;    // 요청한 사용자의 평가. 1 추천, -1 비추천, 0 취소, null 평가한 적 없음 (로그인하지 않았으면 항상 null)
};

// 점주가 설정하는 카탈로그 생성 조건입니다. PUT /admin/catalog/config와 POST /admin/catalog/preview가 이 형식을 받습니다.
// randomSeed는 클라이언트가 정하는 0 이상 2^32 미만의 정수이며, 같은 요청은 같은 카탈로그를 만듭니다.
type CatalogConfig =
  | { mode: 'seeds'; seedTrackIds: string[]; blacklist: Blacklist; n: number; randomSeed: number }   // 기준곡 방식
  | { mode: 'range'; valenceMin: number; valenceMax: number; energyMin: number; energyMax: number; blacklist: Blacklist; n: number; randomSeed: number };   // 범위 방식

// 카탈로그에서 제외할 곡과 아티스트입니다. 제외할 것이 없으면 빈 배열을 보냅니다.
type Blacklist = {
  trackIds: string[];    // 제외할 곡의 Spotify ID
  artistIds: string[];   // 제외할 아티스트의 Spotify ID. 이 아티스트가 참여한 곡을 모두 제외합니다.
};

// CatalogConfig의 곡 ID와 아티스트 ID를 객체로 펼친 것입니다. GET /catalog/config가 이 형식을 반환합니다.
// 기준곡 방식의 seedTrackIds가 seedTracks로, blacklist가 ExpandedBlacklist로 바뀌는 것 말고는 CatalogConfig와 같습니다.
type ExpandedCatalogConfig =
  | { mode: 'seeds'; seedTracks: Track[]; blacklist: ExpandedBlacklist; n: number; randomSeed: number }    // 기준곡 방식. seedTrackIds와 같은 순서
  | { mode: 'range'; valenceMin: number; valenceMax: number; energyMin: number; energyMax: number; blacklist: ExpandedBlacklist; n: number; randomSeed: number };   // 범위 방식

type ExpandedBlacklist = {
  tracks: Track[];      // trackIds와 같은 순서
  artists: Artist[];    // artistIds와 같은 순서
};

// PUT /admin/catalog/config는 T가 TrackWithContext, POST /admin/catalog/preview는 T가 Track입니다.
type CatalogResult<T> = {
  tracks: T[];
  status: 'complete' | 'insufficient-candidates' | 'empty';
  candidateCount: number;  // 기준곡을 포함한 영역 안의 고유 후보 곡 수. 블랙리스트에 걸린 곡은 세지 않습니다.
};

type QueueEntry = {
  queueId: string;
  track: TrackWithContext;
  requestedAt: number;     // epoch ms
  mine: boolean;           // 로그인한 사용자 본인이 신청한 곡이면 true (로그인하지 않았으면 항상 false)
};

type NowPlayingEntry = {
  track: TrackWithContext;
  startedAt: number;       // epoch ms
  source: 'request' | 'fallback';   // 고객 신청 / 대기열이 비어 자동 재생
};
```

매장 응답에 포함된 곡은 모두 `TrackWithContext`입니다. 카탈로그, 검색 결과, `GET /state`의 `nowPlaying`과 `queue`, `POST /queue`와 `PUT /admin/now-playing`의 응답, `GET /admin/fallback-track`의 곡이 해당합니다. 매장과 무관한 `GET /api/me/requests`의 곡, 카탈로그에 속하지 않은 후보를 보여 주는 `POST /admin/catalog/preview`의 곡, 설정의 내용을 보여 주는 `GET /catalog/config`의 기준곡(`seedTracks`)과 블랙리스트 곡(`blacklist.tracks`)만 `requestStatus`와 `myRating`이 없는 `Track`입니다. `requestStatus` 값에 따른 화면 처리 기준은 다음과 같습니다.

| `requestStatus` | 화면 처리 |
|---|---|
| `available` | 활성 상태로 표시합니다. |
| `blacklisted` | 비활성 상태로 표시하고 "이 매장에서 제외한 곡"이라고 안내합니다. |
| `out-of-catalog` | **비활성** 상태로 표시합니다. |
| `already-queued` | 비활성 상태로 표시하고 "대기 중"이라고 안내합니다. |
| `now-playing` | 비활성 상태로 표시하고 "재생 중"이라고 안내합니다. |
| `recently-played` | 비활성 상태로 표시하고 "최근 재생됨"이라고 안내합니다. |

하나의 곡에 여러 상태가 동시에 해당될 수 있습니다. 예를 들어 재생 중인 곡은 재생 시작 후 30분 이내이므로 `recently-played`에도 해당되며, 대기 중인 곡은 영역이 변경되어 카탈로그에서 빠지면 `out-of-catalog`에도 해당됩니다. 블랙리스트에 걸린 곡은 카탈로그에도 없으므로 `out-of-catalog`에도 해당됩니다. 이 경우 서버는 아래 우선순위에서 가장 앞선 하나의 상태만 반환합니다.

`now-playing` > `already-queued` > `blacklisted` > `out-of-catalog` > `recently-played` > `available`

### myRating

`myRating`은 요청한 사용자가 이 매장에서 그 곡에 남긴 평가입니다.

| `myRating` | 의미 |
|---|---|
| `1` | 추천했습니다. |
| `-1` | 비추천했습니다. |
| `0` | 평가를 취소했습니다. 한 번이라도 평가한 곡이므로 재생 중이 아니어도 다시 평가할 수 있습니다. |
| `null` | 평가한 적이 없습니다. 로그인하지 않았을 때와 관리자 응답에서는 항상 `null`입니다. |

- 화면에서는 `0`과 `null` 모두 선택된 버튼이 없는 상태로 표시합니다. 둘의 차이는 재생 중이 아닐 때의 평가 가능 여부(`PUT /ratings/:id` 참고)입니다.
- 평가는 매장별로 독립적입니다. 다른 매장에서 남긴 평가는 반영되지 않습니다.
- `myRating`이 바뀌어도 `catalogHash`는 바뀌지 않습니다. 평가를 저장하거나 취소한 뒤에는 클라이언트가 자기 상태를 직접 갱신해 주십시오. 다른 기기에서 바꾼 평가는 목록을 다시 불러올 때 반영되며, `GET /state`의 `nowPlaying`과 `queue`의 곡은 폴링할 때마다 최신 값으로 교체됩니다.

### 에러 형식과 코드

모든 에러 응답은 아래 형식을 따릅니다. `retryAfterSec` 항목은 429 Too Many Requests 응답에서만 포함됩니다. `message`는 사람이 읽을 수 있는 한국어 안내 문장이며 표현이 바뀔 수 있으므로, 동작을 분기할 때에는 `code` 값을 사용해 주십시오.

```json
{ "error": { "code": "TRACK_COOLDOWN", "message": "최근에 재생된 곡입니다.", "retryAfterSec": 1200 } }
```

| 상태 | code | 의미 |
|---|---|---|
| 400 Bad Request | `INVALID_INPUT` | 요청 형식이 올바르지 않습니다. |
| 401 Unauthorized | `CUSTOMER_UNAUTHORIZED` | 로그인이 필요하거나 세션이 없거나 만료되었습니다. |
| 401 Unauthorized | `UNAUTHORIZED` | 관리자 토큰이 없거나 유효하지 않습니다. |
| 401 Unauthorized | `INVALID_CREDENTIALS` | 관리자 비밀번호가 올바르지 않습니다. |
| 401 Unauthorized | `INVALID_KAKAO_CODE` | 카카오 인가 코드가 올바르지 않거나, 만료되었거나, 이미 사용되었습니다. |
| 403 Forbidden | `BLACKLISTED` | 점주가 이 매장에서 제외한 곡입니다. 곡 자체나 곡의 아티스트가 블랙리스트에 있습니다. |
| 403 Forbidden | `OUT_OF_CATALOG` | 현재 카탈로그에 없는 곡입니다. |
| 404 Not Found | `STORE_NOT_FOUND` | 등록되지 않은 `storeId`입니다. |
| 404 Not Found | `TRACK_NOT_FOUND` | 데이터셋에 등록되지 않은 곡입니다. |
| 404 Not Found | `ARTIST_NOT_FOUND` | 데이터셋에 등록되지 않은 아티스트입니다. |
| 404 Not Found | `ALBUM_NOT_FOUND` | 데이터셋에 등록되지 않은 앨범입니다. |
| 404 Not Found | `QUEUE_ITEM_NOT_FOUND` | 존재하지 않는 `queueId`입니다. |
| 409 Conflict | `TRACK_ALREADY_QUEUED` | 해당 곡이 이미 대기 중이거나 재생 중입니다. |
| 409 Conflict | `MY_REQUEST_PENDING` | 본인이 신청한 곡이 아직 대기열에 있습니다. 해당 곡의 재생이 시작되면 다시 신청할 수 있습니다. |
| 409 Conflict | `NOT_NEXT_IN_QUEUE` | 재생을 보고한 곡이 대기열의 맨 앞 곡이 아닙니다. |
| 409 Conflict | `NOT_NOW_PLAYING` | 지금 재생 중이 아니고 평가한 적도 없는 곡에는 새로 평가할 수 없습니다. |
| 409 Conflict | `NO_TRACKS` | 재생할 수 있는 곡이 없습니다. 카탈로그에 곡이 하나도 없는 경우입니다. |
| 429 Too Many Requests | `TRACK_COOLDOWN` | 해당 곡이 최근 30분 이내에 재생되었습니다. `retryAfterSec`이 포함됩니다. |
| 500 Internal Server Error | `INTERNAL_ERROR` | 서버에서 예상하지 못한 오류가 발생했습니다. DB 저장이나 조회에 실패한 경우를 포함합니다. 잠시 후 다시 시도해 주십시오. |
| 502 Bad Gateway | `KAKAO_UNAVAILABLE` | 카카오 서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주십시오. |



## 3. 공개 API

공개 API는 관리자 토큰 없이 호출할 수 있으며, 고객 화면과 관리자 화면에서 함께 사용합니다. 엔드포인트별 로그인 요구 사항은 다음과 같습니다.

| 엔드포인트 | 로그인 |
|---|---|
| `GET /`, `GET /catalog/config`, `GET /search/artists`, `GET /search/albums` | 필요하지 않습니다. |
| `GET /catalog`, `GET /search`, `GET /artists/:id`, `GET /albums/:id`, `GET /state`, `GET /me` | 선택입니다. 로그인하면 `mine`, 신청 가능 여부, 곡의 `myRating`에 사용자 정보가 반영됩니다. |
| `POST /queue`, `PUT /ratings/:id`, `DELETE /ratings/:id` | 필수입니다. 로그인하지 않았으면 401 Unauthorized(`CUSTOMER_UNAUTHORIZED`)가 반환됩니다. |

로그인이 선택인 엔드포인트에서 세션 토큰이 없거나 만료되었거나 유효하지 않으면 오류가 아니라 로그인하지 않은 상태로 처리됩니다. 따라서 폴링(`GET /state`)은 세션이 만료되어도 끊기지 않습니다. 로그인 상태는 `GET /me`로 확인해 주십시오.

### GET /

매장의 식별자와 이름을 반환합니다. 화면에 매장 이름을 표시할 때 사용하며, 로그인은 필요하지 않습니다.

응답 `200 OK`:
```json
{ "storeId": "k3m9x2pq", "name": "제주대학교 공과대학4호관 414호" }
```

### GET /catalog/config

현재 활성인 카탈로그 설정을 곡 ID와 아티스트 ID 대신 객체로 펼친 형태(`ExpandedCatalogConfig`)로 반환합니다. 점주가 `PUT /admin/catalog/config`로 설정한 적이 없는 매장은 설정이 없으므로 본문이 `null`입니다. 로그인은 필요하지 않으며, 고객 화면과 관리자 화면이 함께 사용합니다.

- 기준곡(`seedTracks`)과 블랙리스트(`blacklist.tracks`, `blacklist.artists`)가 `Track`, `Artist` 객체로 들어 있으므로, 별도의 조회 없이 제목, 이름, 이미지를 표시할 수 있습니다.
- 순서는 설정할 때 보낸 ID의 순서이며 중복은 제거된 상태입니다.
- 곡 데이터가 갱신되어 블랙리스트의 곡이나 아티스트가 더 이상 데이터셋에 없으면, 그 항목은 응답에서 빠지고 블랙리스트 판정에도 쓰이지 않습니다.
- 설정을 다시 저장하거나 미리보려면 각 객체의 `id`를 모아 `seedTrackIds`, `blacklist.trackIds`, `blacklist.artistIds`로 보내면 됩니다.

응답 `200 OK` (설정 전):
```json
null
```

응답 `200 OK` (기준곡 방식):
```json
{
  "mode": "seeds",
  "seedTracks": [
    {
      "id": "0kwrPQkiGVE8KTHalH1uMo",
      "title": "Super Shy",
      "artist": "NewJeans",
      "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
      "duration": 154666,
      "playCount": 924701492,
      "albumId": "4N1fROq2oeyLGAlQ1C1j18",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
      "previewUrl": "https://p.scdn.co/mp3-preview/dab062e2cc708a2680ce84953a3581c5a679a230",
      "valence": 0.0668,
      "arousal": 0.4164
    },
    {
      "id": "5nvRWKWqHFMAxAxPTzDr0R",
      "title": "How You Like That",
      "artist": "BLACKPINK",
      "artistIds": ["41MozSoPIsD1dJM0CLPjZF"],
      "duration": 181263,
      "playCount": 1306085031,
      "albumId": "19vSttgdhH7PoAbvXBY7VT",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d0000485157f5bb0f7a90c35a4bcbb727",
      "previewUrl": "https://p.scdn.co/mp3-preview/a8d2ab2654b8c5fb01c221ede1d12f22c561a0d6",
      "valence": -0.335,
      "arousal": 0.4306
    },
    {
      "id": "0Q5VnK2DYzRyfqQRJuUtvi",
      "title": "LOVE DIVE",
      "artist": "IVE",
      "artistIds": ["6RHTUrRF63xao58xh9FXYJ"],
      "duration": 177186,
      "playCount": 514867332,
      "albumId": "1AFVTHHm7kKoQ6Rgb25x3p",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048519016f58cc49e6473e1207093",
      "previewUrl": "https://p.scdn.co/mp3-preview/ffeda0e70f8e10861d42135e1cee1c4ea949e09b",
      "valence": -0.1996,
      "arousal": 0.4884
    }
  ],
  "blacklist": {
    "tracks": [
      {
        "id": "02wk5BttM0QL38ERjLPQJB",
        "title": "Cool With You",
        "artist": "NewJeans",
        "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
        "duration": 147880,
        "playCount": 304160031,
        "albumId": "4N1fROq2oeyLGAlQ1C1j18",
        "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
        "previewUrl": "https://p.scdn.co/mp3-preview/598e05a7fd20278aca5477e1993b252e8fc97daf",
        "valence": 0.1116,
        "arousal": 0.1744
      }
    ],
    "artists": [
      {
        "id": "6YVMFz59CuY7ngCxTxjpxE",
        "name": "aespa",
        "imageUrl640": "https://i.scdn.co/image/ab6761610000e5eb91e32e2cd7196e8cdb14c232",
        "imageUrl320": "https://i.scdn.co/image/ab6761610000517491e32e2cd7196e8cdb14c232",
        "imageUrl160": "https://i.scdn.co/image/ab6761610000f17891e32e2cd7196e8cdb14c232",
        "monthlyListeners": 10360510
      }
    ]
  },
  "n": 30,
  "randomSeed": 1234567890
}
```

응답 `200 OK` (범위 방식, 블랙리스트 없음):
```json
{
  "mode": "range",
  "valenceMin": -0.5,
  "valenceMax": 0.5,
  "energyMin": -0.2,
  "energyMax": 0.8,
  "blacklist": { "tracks": [], "artists": [] },
  "n": 30,
  "randomSeed": 1234567890
}
```

### GET /catalog

활성 카탈로그를 재생 수(`playCount`)가 많은 순으로 반환합니다. 재생 수가 같으면 곡 ID순입니다. 응답은 `TrackWithContext[]`이며, 모두 카탈로그 안의 곡이므로 `out-of-catalog`와 `blacklisted` 상태는 포함되지 않습니다. 로그인하면 각 곡의 `myRating`에 사용자의 평가가 반영되고, 로그인하지 않았으면 모두 `null`입니다. 점주가 영역을 설정하기 전이거나 영역 안에 곡이 없으면 빈 배열(`[]`)입니다.

카탈로그가 바뀌었는지는 `GET /state`의 `catalogHash`로 감지합니다. 화면을 열 때는 **`GET /state`를 먼저 호출해 `catalogHash`를 저장한 뒤** 이 API를 호출하고, 이후 폴링에서 `catalogHash`가 저장한 값과 달라지면 새 값을 저장하고 이 API를 다시 호출해 주십시오. 신청이 실패한 후에도 다시 호출해 주십시오.

요청 헤더(선택): `Authorization: Bearer <세션 토큰>`

응답 `200 OK`:
```json
[
  {
    "id": "1hciAV5LrrTkRV0g0StZ6h",
    "title": "Butter",
    "artist": "방탄소년단",
    "artistIds": ["3Nrfpe0tUJi4K4DXYWgMUX"],
    "duration": 164441,
    "playCount": 1524463769,
    "albumId": "0E4HPJE6DPIc2OUmJ8rTP0",
    "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048512a7ffc5834a6a087a8125e1e",
    "previewUrl": "https://p.scdn.co/mp3-preview/4d63fe1638aa41592706f835bd076443b09d8afa",
    "valence": -0.3664,
    "arousal": 0.4372,
    "requestStatus": "already-queued",
    "myRating": null
  },
  {
    "id": "5nvRWKWqHFMAxAxPTzDr0R",
    "title": "How You Like That",
    "artist": "BLACKPINK",
    "artistIds": ["41MozSoPIsD1dJM0CLPjZF"],
    "duration": 181263,
    "playCount": 1306085031,
    "albumId": "19vSttgdhH7PoAbvXBY7VT",
    "albumThumbUrl": "https://i.scdn.co/image/ab67616d0000485157f5bb0f7a90c35a4bcbb727",
    "previewUrl": "https://p.scdn.co/mp3-preview/a8d2ab2654b8c5fb01c221ede1d12f22c561a0d6",
    "valence": -0.335,
    "arousal": 0.4306,
    "requestStatus": "now-playing",
    "myRating": 1
  },
  {
    "id": "0kwrPQkiGVE8KTHalH1uMo",
    "title": "Super Shy",
    "artist": "NewJeans",
    "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
    "duration": 154666,
    "playCount": 924701492,
    "albumId": "4N1fROq2oeyLGAlQ1C1j18",
    "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
    "previewUrl": "https://p.scdn.co/mp3-preview/dab062e2cc708a2680ce84953a3581c5a679a230",
    "valence": 0.0668,
    "arousal": 0.4164,
    "requestStatus": "available",
    "myRating": 1
  },
  {
    "id": "0Q5VnK2DYzRyfqQRJuUtvi",
    "title": "LOVE DIVE",
    "artist": "IVE",
    "artistIds": ["6RHTUrRF63xao58xh9FXYJ"],
    "duration": 177186,
    "playCount": 514867332,
    "albumId": "1AFVTHHm7kKoQ6Rgb25x3p",
    "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048519016f58cc49e6473e1207093",
    "previewUrl": "https://p.scdn.co/mp3-preview/ffeda0e70f8e10861d42135e1cee1c4ea949e09b",
    "valence": -0.1996,
    "arousal": 0.4884,
    "requestStatus": "recently-played",
    "myRating": 0
  }
]
```

### GET /search

분석된 전체 곡을 대상으로 검색합니다. 점주가 블랙리스트로 제외한 곡은 `blacklisted`, 그 밖에 현재 카탈로그에 없는 곡은 `out-of-catalog` 상태로 반환되며, 화면에서는 비활성 상태로 표시해야 합니다.

| 쿼리 파라미터 | 규칙 |
|---|---|
| `q` | 필수이며 앞뒤 공백을 제외하고 1자 이상이어야 합니다. 제목과 아티스트를 대상으로 부분 일치 검색을 수행합니다. 대소문자, 전각과 반각, 연속된 공백의 차이는 무시합니다. |
| `limit` | 기본값은 20이며 최대 50입니다. |
| `offset` | 기본값은 0입니다. |

결과는 일치 정도에 따라 아래 순서로 정렬됩니다. 같은 단계 안에서는 재생 수(`playCount`)가 많은 순이며, 재생 수도 같으면 곡 ID순입니다.

1. 제목이 검색어와 같은 곡
2. 참여 아티스트 중 한 명의 이름이 검색어와 같은 곡
3. 제목이 검색어로 시작하는 곡
4. 참여 아티스트 중 한 명의 이름이 검색어로 시작하는 곡
5. 제목에 검색어가 들어 있는 곡
6. 아티스트에 검색어가 들어 있는 곡

유의 사항은 다음과 같습니다.
- 검색 대상인 "전체 곡"은 Spotify 전체가 아니라 **분석이 완료된 곡**을 의미합니다. 검색 결과가 없으면 "등록되지 않은 곡입니다"와 같은 안내 문구를 표시해 주십시오.
- 입력 중 불필요한 호출을 줄이기 위해 300ms 디바운스를 권장합니다. 검색어가 짧으면 일치하는 곡이 많아 `total`이 커질 수 있으므로, `limit`과 `offset`으로 나누어 불러 주십시오.
- `offset`이 `total` 이상이면 에러가 아니라 빈 `tracks`와 `total`을 반환합니다.
- `q`가 비어 있거나 공백뿐이거나, `limit`이 허용 범위를 벗어나거나, `offset`이 음수이면 400 Bad Request(`INVALID_INPUT`)가 반환됩니다.

요청: `GET /search?q=newjeans&limit=2&offset=0`

요청 헤더(선택): `Authorization: Bearer <세션 토큰>`. 로그인하면 각 곡의 `myRating`에 사용자의 평가가 반영되고, 로그인하지 않았으면 모두 `null`입니다.

응답 `200 OK` (`total`은 일치하는 전체 건수이며, `tracks`는 현재 페이지의 결과입니다):
```json
{
  "query": "newjeans",
  "total": 42,
  "tracks": [
    {
      "id": "0a4MMyCrzT0En247IhqZbD",
      "title": "Hype Boy",
      "artist": "NewJeans",
      "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
      "duration": 179026,
      "playCount": 811524203,
      "albumId": "1HMLpmZAnNyl9pxvOnTovV",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048519d28fd01859073a3ae6ea209",
      "previewUrl": "https://p.scdn.co/mp3-preview/7c55950057fc446dc2ce59671dff4fa6b3ef52a7",
      "valence": 0.4124,
      "arousal": 0.9168,
      "requestStatus": "out-of-catalog",
      "myRating": -1
    },
    {
      "id": "02wk5BttM0QL38ERjLPQJB",
      "title": "Cool With You",
      "artist": "NewJeans",
      "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
      "duration": 147880,
      "playCount": 304160031,
      "albumId": "4N1fROq2oeyLGAlQ1C1j18",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
      "previewUrl": "https://p.scdn.co/mp3-preview/598e05a7fd20278aca5477e1993b252e8fc97daf",
      "valence": 0.1116,
      "arousal": 0.1744,
      "requestStatus": "blacklisted",
      "myRating": 1
    }
  ]
}
```

### GET /search/artists

아티스트를 이름으로 검색합니다. 점주가 블랙리스트에 넣을 아티스트를 찾을 때 사용하며, 로그인은 필요하지 않습니다. 쿼리 파라미터(`q`, `limit`, `offset`)의 규칙과 오류는 `GET /search`와 같습니다.

결과는 이름이 검색어와 같은 아티스트, 검색어로 시작하는 아티스트, 검색어가 들어 있는 아티스트 순으로 정렬됩니다. 같은 단계 안에서는 월간 청취자 수(`monthlyListeners`)가 많은 순이며, 값이 없는 아티스트는 뒤에 옵니다. 그래도 같으면 아티스트 ID순입니다. 비교할 때 대소문자, 전각과 반각, 연속된 공백의 차이는 무시합니다.

요청: `GET /search/artists?q=ive&limit=2&offset=0`

응답 `200 OK` (`artists`는 `Artist[]`입니다):
```json
{
  "query": "ive",
  "total": 16,
  "artists": [
    {
      "id": "6RHTUrRF63xao58xh9FXYJ",
      "name": "IVE",
      "imageUrl640": "https://i.scdn.co/image/ab6761610000e5eb449a2f7de5ed6d211cf0eee8",
      "imageUrl320": "https://i.scdn.co/image/ab67616100005174449a2f7de5ed6d211cf0eee8",
      "imageUrl160": "https://i.scdn.co/image/ab6761610000f178449a2f7de5ed6d211cf0eee8",
      "monthlyListeners": 6918962
    },
    {
      "id": "1CF8aEN939swnuIZGFI7Hk",
      "name": "The Word Alive",
      "imageUrl640": "https://i.scdn.co/image/ab6761610000e5eb865a390dbf2c7f3902722f82",
      "imageUrl320": "https://i.scdn.co/image/ab67616100005174865a390dbf2c7f3902722f82",
      "imageUrl160": "https://i.scdn.co/image/ab6761610000f178865a390dbf2c7f3902722f82",
      "monthlyListeners": 1660868
    }
  ]
}
```

### GET /search/albums

앨범을 앨범 이름과 앨범 아티스트로 검색합니다. 로그인은 필요하지 않습니다. 쿼리 파라미터(`q`, `limit`, `offset`)의 규칙과 오류는 `GET /search`와 같습니다.

결과는 `GET /search`의 6단계에서 곡 제목 자리에 앨범 이름을, 참여 아티스트 자리에 앨범 아티스트를 넣은 순서로 정렬됩니다. 같은 단계 안에서는 앨범에 수록된 곡 중 가장 많이 재생된 곡의 재생 수가 많은 순이며(데이터셋에 수록곡이 없는 앨범은 0으로 봅니다), 그래도 같으면 앨범 ID순입니다.

1. 앨범 이름이 검색어와 같은 앨범
2. 앨범 아티스트 중 한 명의 이름이 검색어와 같은 앨범
3. 앨범 이름이 검색어로 시작하는 앨범
4. 앨범 아티스트 중 한 명의 이름이 검색어로 시작하는 앨범
5. 앨범 이름에 검색어가 들어 있는 앨범
6. 앨범 아티스트에 검색어가 들어 있는 앨범

요청: `GET /search/albums?q=love%20dive&limit=2&offset=0`

응답 `200 OK` (`albums`는 `Album[]`입니다):
```json
{
  "query": "love dive",
  "total": 2,
  "albums": [
    {
      "id": "1AFVTHHm7kKoQ6Rgb25x3p",
      "name": "LOVE DIVE",
      "type": "single",
      "artist": "IVE",
      "artistIds": ["6RHTUrRF63xao58xh9FXYJ"],
      "releaseDate": "2022-04-05",
      "coverUrl640": "https://i.scdn.co/image/ab67616d0000b2739016f58cc49e6473e1207093",
      "coverUrl300": "https://i.scdn.co/image/ab67616d00001e029016f58cc49e6473e1207093",
      "coverUrl64": "https://i.scdn.co/image/ab67616d000048519016f58cc49e6473e1207093"
    },
    {
      "id": "3f8XSIlawxdk1oGTXUbIuX",
      "name": "LOVE DIVE -Japanese version-",
      "type": "single",
      "artist": "IVE",
      "artistIds": ["6RHTUrRF63xao58xh9FXYJ"],
      "releaseDate": "2023-01-16",
      "coverUrl640": "https://i.scdn.co/image/ab67616d0000b273fd8b66dfb652411b2e5b35cd",
      "coverUrl300": "https://i.scdn.co/image/ab67616d00001e02fd8b66dfb652411b2e5b35cd",
      "coverUrl64": "https://i.scdn.co/image/ab67616d00004851fd8b66dfb652411b2e5b35cd"
    }
  ]
}
```

### GET /artists/:id

아티스트 상세 화면을 위해 아티스트 정보와 그 아티스트가 참여한 곡 목록을 반환합니다. 검색 결과에서 아티스트를 선택했을 때 사용합니다.

응답은 `Artist`의 필드에 `totalTracks`와 `tracks`를 더한 객체입니다.
- `totalTracks`는 아티스트가 참여한 곡 전체의 수이며, `tracks`는 현재 페이지의 곡(`TrackWithContext[]`)입니다.
- 참여한 곡은 곡의 `artistIds`에 이 아티스트가 들어 있는 곡으로, 피처링으로 참여한 곡도 포함합니다. 아티스트 블랙리스트가 제외하는 곡과 같습니다.
- 곡은 재생 수(`playCount`)가 많은 순이며, 재생 수가 같으면 곡 ID순입니다.
- 곡의 `requestStatus`는 `GET /search`와 같이 이 매장의 상태가 반영되므로, 블랙리스트에 걸린 곡은 `blacklisted`, 카탈로그 밖의 곡은 `out-of-catalog`입니다.

| 쿼리 파라미터 | 규칙 |
|---|---|
| `limit` | 기본값은 20이며 최대 50입니다. |
| `offset` | 기본값은 0입니다. |

유의 사항은 다음과 같습니다.
- `offset`이 `totalTracks` 이상이면 에러가 아니라 빈 `tracks`와 `totalTracks`를 반환합니다. 다음 페이지를 불러올 때에도 아티스트 정보가 함께 반환됩니다.
- 데이터셋에 없는 아티스트이면 404 Not Found(`ARTIST_NOT_FOUND`), `limit`이 허용 범위를 벗어나거나 `offset`이 음수이면 400 Bad Request(`INVALID_INPUT`)가 반환됩니다.

요청: `GET /artists/6RHTUrRF63xao58xh9FXYJ?limit=2&offset=0`

요청 헤더(선택): `Authorization: Bearer <세션 토큰>`. 로그인하면 각 곡의 `myRating`에 사용자의 평가가 반영되고, 로그인하지 않았으면 모두 `null`입니다.

응답 `200 OK`:
```json
{
  "id": "6RHTUrRF63xao58xh9FXYJ",
  "name": "IVE",
  "imageUrl640": "https://i.scdn.co/image/ab6761610000e5eb449a2f7de5ed6d211cf0eee8",
  "imageUrl320": "https://i.scdn.co/image/ab67616100005174449a2f7de5ed6d211cf0eee8",
  "imageUrl160": "https://i.scdn.co/image/ab6761610000f178449a2f7de5ed6d211cf0eee8",
  "monthlyListeners": 6918962,
  "totalTracks": 137,
  "tracks": [
    {
      "id": "0Q5VnK2DYzRyfqQRJuUtvi",
      "title": "LOVE DIVE",
      "artist": "IVE",
      "artistIds": ["6RHTUrRF63xao58xh9FXYJ"],
      "duration": 177186,
      "playCount": 514867332,
      "albumId": "1AFVTHHm7kKoQ6Rgb25x3p",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048519016f58cc49e6473e1207093",
      "previewUrl": "https://p.scdn.co/mp3-preview/ffeda0e70f8e10861d42135e1cee1c4ea949e09b",
      "valence": -0.1996,
      "arousal": 0.4884,
      "requestStatus": "available",
      "myRating": null
    },
    {
      "id": "6CV6j2xz54thzlrWML3kAW",
      "title": "After LIKE",
      "artist": "IVE",
      "artistIds": ["6RHTUrRF63xao58xh9FXYJ"],
      "duration": 176973,
      "playCount": 494668679,
      "albumId": "4MNb9ii6LzgcCT8PrvdClb",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048511abe22e6883e5a8b3f4726e2",
      "previewUrl": "https://p.scdn.co/mp3-preview/eaa3bc88f2a9af609aa49294c2ef49000a6d38b3",
      "valence": 0.036,
      "arousal": 0.8654,
      "requestStatus": "out-of-catalog",
      "myRating": null
    }
  ]
}
```

### GET /albums/:id

앨범 상세 화면을 위해 앨범 정보와 수록곡 목록을 반환합니다. 검색 결과에서 앨범을 선택했을 때 사용합니다.

응답은 `Album`의 필드에 `totalTracks`와 `tracks`를 더한 객체입니다.
- `totalTracks`는 데이터셋에 있는 수록곡 전체의 수이며, `tracks`는 현재 페이지의 곡(`TrackWithContext[]`)입니다.
- 수록곡은 **분석이 완료된 곡**만 포함하므로 실제 앨범의 곡 수보다 적을 수 있으며, 0곡인 앨범도 있습니다.
- 곡은 수록 순서가 아니라 재생 수(`playCount`)가 많은 순이며, 재생 수가 같으면 곡 ID순입니다. 데이터셋에 트랙 번호가 없기 때문입니다.
- 곡의 `requestStatus`는 `GET /search`와 같이 이 매장의 상태가 반영됩니다.

쿼리 파라미터(`limit`, `offset`)의 규칙과 `offset`이 `totalTracks` 이상일 때의 동작은 `GET /artists/:id`와 같습니다. 컴필레이션처럼 수록곡이 많은 앨범이 있으므로 나누어 불러 주십시오. 데이터셋에 없는 앨범이면 404 Not Found(`ALBUM_NOT_FOUND`), `limit`이 허용 범위를 벗어나거나 `offset`이 음수이면 400 Bad Request(`INVALID_INPUT`)가 반환됩니다.

요청: `GET /albums/4N1fROq2oeyLGAlQ1C1j18?limit=2&offset=0`

요청 헤더(선택): `Authorization: Bearer <세션 토큰>`. 로그인하면 각 곡의 `myRating`에 사용자의 평가가 반영되고, 로그인하지 않았으면 모두 `null`입니다.

응답 `200 OK`:
```json
{
  "id": "4N1fROq2oeyLGAlQ1C1j18",
  "name": "NewJeans 2nd EP 'Get Up'",
  "type": "ep",
  "artist": "NewJeans",
  "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
  "releaseDate": "2023-07-21",
  "coverUrl640": "https://i.scdn.co/image/ab67616d0000b2730744690248ef3ba7b776ea7b",
  "coverUrl300": "https://i.scdn.co/image/ab67616d00001e020744690248ef3ba7b776ea7b",
  "coverUrl64": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
  "totalTracks": 6,
  "tracks": [
    {
      "id": "0kwrPQkiGVE8KTHalH1uMo",
      "title": "Super Shy",
      "artist": "NewJeans",
      "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
      "duration": 154666,
      "playCount": 924701492,
      "albumId": "4N1fROq2oeyLGAlQ1C1j18",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
      "previewUrl": "https://p.scdn.co/mp3-preview/dab062e2cc708a2680ce84953a3581c5a679a230",
      "valence": 0.0668,
      "arousal": 0.4164,
      "requestStatus": "available",
      "myRating": null
    },
    {
      "id": "7woEDtme8YkFiWeyiinIjy",
      "title": "New Jeans",
      "artist": "NewJeans",
      "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
      "duration": 108986,
      "playCount": 591924280,
      "albumId": "4N1fROq2oeyLGAlQ1C1j18",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
      "previewUrl": "https://p.scdn.co/mp3-preview/a37b4269b0dc5e952826d8c43d1b7c072ac39b4c",
      "valence": -0.0184,
      "arousal": 0.1838,
      "requestStatus": "out-of-catalog",
      "myRating": null
    }
  ]
}
```

### GET /state

현재 재생 중인 곡과 대기열을 반환합니다. 이 API는 **폴링 대상**이며, 항상 현재 상태 전체를 반환합니다. 쿼리 파라미터는 없으며, 클라이언트는 응답받은 값으로 화면을 통째로 교체하면 됩니다.

- `catalogHash`는 현재 카탈로그의 곡 목록(순서 포함)에서 서버가 계산한 8자리 16진수 문자열입니다. 값의 의미는 해석하지 말고 **저장한 값과 같은지 다른지만** 비교해 주십시오. 곡 목록이 같으면 같은 값이므로, 점주가 같은 곡 목록을 다시 저장하거나 서버를 재시작해도 값은 바뀌지 않습니다. 곡의 `requestStatus`와 `myRating`이 바뀌는 것은 `catalogHash`에 반영되지 않습니다.
- 재생 중인 곡이 없으면 `nowPlaying`은 `null`입니다.
- `nowPlaying`과 `queue`의 곡은 `TrackWithContext`입니다. 로그인하면 각 곡의 `myRating`에 사용자의 평가가 반영되고, 로그인하지 않았으면 모두 `null`입니다.
- `queue`는 재생 순서대로 정렬되어 있습니다. `mine`은 로그인한 사용자가 신청한 곡이면 `true`이고, 로그인하지 않았으면 모든 항목이 `false`입니다.
- 재생 진행률은 `serverTime`과 `startedAt`을 이용해 계산합니다. 단, 관리자 화면에서는 SDK가 제공하는 재생 위치를 사용합니다.

요청 헤더(선택): `Authorization: Bearer <세션 토큰>`

응답 `200 OK`:
```json
{
  "serverTime": 1761650000000,
  "catalogHash": "9f3a1c7e",
  "nowPlaying": {
    "track": {
      "id": "5nvRWKWqHFMAxAxPTzDr0R",
      "title": "How You Like That",
      "artist": "BLACKPINK",
      "artistIds": ["41MozSoPIsD1dJM0CLPjZF"],
      "duration": 181263,
      "playCount": 1306085031,
      "albumId": "19vSttgdhH7PoAbvXBY7VT",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d0000485157f5bb0f7a90c35a4bcbb727",
      "previewUrl": "https://p.scdn.co/mp3-preview/a8d2ab2654b8c5fb01c221ede1d12f22c561a0d6",
      "valence": -0.335,
      "arousal": 0.4306,
      "requestStatus": "now-playing",
      "myRating": 1
    },
    "startedAt": 1761649900000,
    "source": "request"
  },
  "queue": [
    {
      "queueId": "q7",
      "track": {
        "id": "1hciAV5LrrTkRV0g0StZ6h",
        "title": "Butter",
        "artist": "방탄소년단",
        "artistIds": ["3Nrfpe0tUJi4K4DXYWgMUX"],
        "duration": 164441,
        "playCount": 1524463769,
        "albumId": "0E4HPJE6DPIc2OUmJ8rTP0",
        "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048512a7ffc5834a6a087a8125e1e",
        "previewUrl": "https://p.scdn.co/mp3-preview/4d63fe1638aa41592706f835bd076443b09d8afa",
        "valence": -0.3664,
        "arousal": 0.4372,
        "requestStatus": "already-queued",
        "myRating": null
      },
      "requestedAt": 1761649950000,
      "mine": true
    }
  ]
}
```

재생 중인 곡과 대기 중인 곡이 모두 없는 경우의 응답은 다음과 같습니다.
```json
{ "serverTime": 1761650000000, "catalogHash": "9f3a1c7e", "nowPlaying": null, "queue": [] }
```

### POST /queue

곡을 신청합니다. 로그인이 필요하므로 `Authorization: Bearer <세션 토큰>` 헤더를 보내야 합니다. 로그인하지 않았거나 세션이 만료되었으면 401 Unauthorized(`CUSTOMER_UNAUTHORIZED`)가 반환되며, 이 응답을 받으면 저장한 토큰을 지우고 로그인 화면으로 이동시켜 주십시오. 접수된 신청은 신청 이력(`GET /api/me/requests`)에도 기록됩니다.

요청:
```json
{ "id": "0kwrPQkiGVE8KTHalH1uMo" }
```

성공 `201 Created` (`QueueEntry`. `track`은 `TrackWithContext`입니다):
```json
{
  "queueId": "q8",
  "track": {
    "id": "0kwrPQkiGVE8KTHalH1uMo",
    "title": "Super Shy",
    "artist": "NewJeans",
    "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
    "duration": 154666,
    "playCount": 924701492,
    "albumId": "4N1fROq2oeyLGAlQ1C1j18",
    "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
    "previewUrl": "https://p.scdn.co/mp3-preview/dab062e2cc708a2680ce84953a3581c5a679a230",
    "valence": 0.0668,
    "arousal": 0.4164,
    "requestStatus": "already-queued",
    "myRating": 1
  },
  "requestedAt": 1761650010000,
  "mine": true
}
```

요청은 아래 순서로 검사되며, 가장 먼저 해당되는 에러가 반환됩니다.

| 순서 | 상태 | code |
|---|---|---|
| 1 | 401 Unauthorized | `CUSTOMER_UNAUTHORIZED` |
| 2 | 400 Bad Request | `INVALID_INPUT` |
| 3 | 404 Not Found | `TRACK_NOT_FOUND` |
| 4 | 403 Forbidden | `BLACKLISTED` |
| 5 | 403 Forbidden | `OUT_OF_CATALOG` |
| 6 | 409 Conflict | `TRACK_ALREADY_QUEUED` |
| 7 | 429 Too Many Requests | `TRACK_COOLDOWN` |
| 8 | 409 Conflict | `MY_REQUEST_PENDING` |

에러 응답 예시는 다음과 같습니다. 나머지 코드는 2절의 형식과 표를 따릅니다.
```jsonc
// 401 Unauthorized (CUSTOMER_UNAUTHORIZED): 저장한 토큰을 지우고 로그인 화면으로 이동합니다.
{ "error": { "code": "CUSTOMER_UNAUTHORIZED", "message": "로그인이 필요합니다." } }

// 403 Forbidden (BLACKLISTED): 카탈로그를 다시 불러오고 안내 문구를 표시합니다.
{ "error": { "code": "BLACKLISTED", "message": "이 매장에서 제외한 곡입니다." } }

// 403 Forbidden (OUT_OF_CATALOG): 카탈로그를 다시 불러오고 안내 문구를 표시합니다.
{ "error": { "code": "OUT_OF_CATALOG", "message": "현재 카탈로그에 없는 곡입니다." } }

// 429 Too Many Requests (TRACK_COOLDOWN)
{ "error": { "code": "TRACK_COOLDOWN", "message": "최근에 재생된 곡입니다.", "retryAfterSec": 1200 } }

// 409 Conflict (MY_REQUEST_PENDING)
{ "error": { "code": "MY_REQUEST_PENDING", "message": "이미 대기열에 신청한 곡이 있습니다." } }
```

신청이 성공하면 응답을 화면에 즉시 반영하고(낙관적 업데이트), 이후 폴링 결과로 덮어씁니다.

### GET /me

현재 사용자의 신청 가능 상태를 반환합니다. 신청 버튼의 활성화 여부를 표시하는 데 사용하며, 로그인은 선택입니다. 이 API로 로그인 여부와 신청 가능 여부를 함께 확인할 수 있습니다.

요청 헤더(선택): `Authorization: Bearer <세션 토큰>`

- `reason`은 `null`, `"MY_REQUEST_PENDING"`, `"LOGIN_REQUIRED"` 중 하나입니다.
- `"LOGIN_REQUIRED"`는 로그인하지 않았거나 세션이 만료되어 로그인한 사용자로 확인되지 않는 경우입니다. 이때는 저장한 토큰이 있다면 지우고 로그인을 안내해 주십시오.
- `"MY_REQUEST_PENDING"`은 로그인한 사용자가 이 매장에 신청한 곡이 대기열에 있는 경우입니다. 재생 중인 곡은 대기 중으로 간주하지 않습니다.

응답 `200 OK` (신청 가능):
```json
{ "canRequest": true, "reason": null }
```

응답 `200 OK` (본인의 곡이 대기 중):
```json
{ "canRequest": false, "reason": "MY_REQUEST_PENDING" }
```

응답 `200 OK` (로그인하지 않음):
```json
{ "canRequest": false, "reason": "LOGIN_REQUIRED" }
```

### PUT /ratings/:id

곡에 추천(`1`) 또는 비추천(`-1`) 평가를 남깁니다. `:id`는 곡의 Spotify ID(`Track.id`)입니다. 로그인이 필수이므로 `Authorization: Bearer <세션 토큰>` 헤더를 보내야 하며, 로그인하지 않았거나 세션이 만료되었으면 401 Unauthorized(`CUSTOMER_UNAUTHORIZED`)가 반환됩니다.

요청: `PUT /ratings/5nvRWKWqHFMAxAxPTzDr0R`
```json
{ "rating": 1 }
```

- `rating`은 `1` 또는 `-1`입니다. `0`을 포함한 다른 값은 400 Bad Request(`INVALID_INPUT`)이며, 평가를 취소할 때는 `DELETE /ratings/:id`를 사용해 주십시오.
- 이미 평가한 곡이면 값을 바꿉니다. 같은 값을 다시 보내도 성공합니다. 한 사용자가 한 매장에서 한 곡에 가지는 평가는 하나입니다.
- **새 평가는 그 매장에서 지금 재생 중인 곡에만 남길 수 있습니다.** 이미 평가한 곡(취소한 곡을 포함해 `myRating`이 `null`이 아닌 곡)은 재생 중이 아니어도 값을 바꿀 수 있습니다. 평가한 적이 없고 재생 중도 아닌 곡에는 409 Conflict(`NOT_NOW_PLAYING`)가 반환됩니다.
- 곡이 끝나는 순간 버튼을 누르면 `NOT_NOW_PLAYING`을 받을 수 있습니다. 이 경우 화면을 이전 상태로 되돌리고 `GET /state`를 다시 호출해 주십시오.
- 성공하면 `204 No Content`가 반환되며 응답 본문은 없습니다. 보낸 `rating`을 화면에 즉시 반영해 주십시오.
- 평가는 서버를 재시작해도 유지됩니다.

요청은 아래 순서로 검사되며, 가장 먼저 해당되는 에러가 반환됩니다.

| 순서 | 상태 | code |
|---|---|---|
| 1 | 401 Unauthorized | `CUSTOMER_UNAUTHORIZED` |
| 2 | 400 Bad Request | `INVALID_INPUT` |
| 3 | 404 Not Found | `TRACK_NOT_FOUND` |
| 4 | 409 Conflict | `NOT_NOW_PLAYING` |

### DELETE /ratings/:id

평가를 취소합니다. 로그인이 필수이며 요청 본문과 응답 본문은 없습니다.

- 성공하면 `204 No Content`가 반환됩니다. 평가한 적이 없거나 이미 취소한 곡도 성공으로 처리하므로, 같은 요청을 반복해도 결과가 같습니다.
- 취소한 곡의 `myRating`은 `null`이 아니라 `0`입니다. 한 번이라도 평가한 곡은 재생 중이 아니어도 `PUT /ratings/:id`로 다시 평가할 수 있으므로, 실수로 취소했을 때 곧바로 다시 평가할 수 있습니다.
- 데이터셋에 없는 곡이면 404 Not Found(`TRACK_NOT_FOUND`), 로그인하지 않았으면 401 Unauthorized(`CUSTOMER_UNAUTHORIZED`)가 반환됩니다.

평가 버튼의 화면 처리 기준은 다음과 같습니다.
- 버튼을 누를 수 있는 곡은 `GET /state`의 `nowPlaying.track.id`와 같은 곡이거나 `myRating`이 `null`이 아닌 곡입니다. 그 밖의 곡에서는 새 평가가 거절되므로 버튼을 숨기거나 비활성으로 표시해 주십시오.
- 선택된 버튼을 다시 누르면 취소(`DELETE`), 다른 버튼을 누르면 저장 또는 변경(`PUT`)입니다.
- 로그인하지 않은 사용자가 버튼을 누르면 로그인 화면으로 이동시켜 주십시오.



## 4. 계정 API

고객은 카카오 계정으로 로그인합니다. 이 절의 경로는 매장과 무관하므로 Base URL이 `https://capstone2-backend-production.up.railway.app/api`입니다.

### 로그인 흐름

1. Frontend가 Kakao JavaScript SDK(`Kakao.init`에는 JavaScript 키를 사용합니다)의 `Kakao.Auth.authorize({ redirectUri, state })`를 호출합니다. `state`는 Frontend가 무작위 문자열을 만들어 브라우저에 저장해 둔 값입니다.
2. 사용자가 카카오에서 로그인하고 동의하면, 카카오가 `redirectUri`로 이동하면서 `?code=...&state=...`를 붙입니다.
3. 콜백 페이지에서 돌아온 `state`가 저장해 둔 값과 같은지 확인하고, 다르면 중단합니다. 서버는 `state`를 검증하지 않으므로 이 확인은 Frontend의 책임입니다.
4. `code`를 `POST /api/auth/kakao/login`으로 보냅니다.
5. 응답의 `token`을 저장하고, 이후 요청마다 `Authorization: Bearer <token>`으로 보냅니다.
6. 주소창에 남은 `code`를 지우도록 화면을 이동(`history.replace` 등)합니다.

유의 사항은 다음과 같습니다.
- `redirectUri`는 서버가 카카오에 보내는 값(서버 환경변수 `KAKAO_REDIRECT_URI`)과 글자 하나까지 같아야 하고, 카카오 개발자 콘솔에도 등록되어 있어야 합니다. 일치하지 않으면 로그인이 401 Unauthorized(`INVALID_KAKAO_CODE`)로 실패합니다. 개발 환경과 배포 환경은 주소가 다르므로 각각 등록하고, 백엔드와 값을 맞춰 주십시오.
- `code`는 한 번만 사용할 수 있고 수명이 짧습니다. 새로고침 등으로 같은 `code`를 다시 보내지 않도록, 처리한 직후 주소에서 지워 주십시오.
- 서버는 카카오 액세스 토큰을 보관하지 않습니다. 로그인 유지는 서버가 발급한 세션 토큰으로만 이루어지며, 세션 토큰은 발급 후 30일 동안 유효합니다.
- 닉네임은 카카오의 필수 동의 항목에서 받아 오며, 로그인할 때마다 카카오의 최신 값으로 갱신됩니다.

### POST /api/auth/kakao/login

세션 토큰 없이 호출합니다. 처음 로그인하는 카카오 계정이면 사용자가 자동으로 만들어집니다.

요청:
```json
{ "code": "카카오가 콜백 주소에 붙여 준 인가 코드" }
```

응답 `200 OK`:
```json
{ "token": "k3Jx9mQ2vL7nR1sT5uY8wZ0aB4cD6eF3gH9iJ2kL5mN", "expiresAt": 1764242000000, "user": { "nickname": "홍길동" } }
```

- `token`은 세션 토큰입니다. 값의 의미는 해석하지 말고 그대로 저장해서 `Authorization` 헤더로 보내 주십시오.
- `expiresAt`은 세션이 만료되는 시각(epoch 밀리초)입니다.
- 같은 사용자가 여러 기기에서 로그인해도 각 기기의 세션은 독립적으로 유지됩니다. 새로 로그인해도 이전 토큰은 무효가 되지 않습니다.
- `code`가 없거나 비어 있으면 400 Bad Request(`INVALID_INPUT`), 카카오가 코드를 거절하면 401 Unauthorized(`INVALID_KAKAO_CODE`), 카카오 서버와 통신하지 못하면 502 Bad Gateway(`KAKAO_UNAVAILABLE`)가 반환됩니다. 502는 같은 `code`로 재시도하지 말고 처음부터 로그인을 다시 시도해 주십시오.

```jsonc
// 401 Unauthorized (INVALID_KAKAO_CODE)
{ "error": { "code": "INVALID_KAKAO_CODE", "message": "카카오 인가 코드가 올바르지 않거나 만료되었습니다." } }
```

### POST /api/auth/logout

현재 세션을 삭제합니다. 요청 본문과 응답 본문은 없습니다.

요청 헤더: `Authorization: Bearer <세션 토큰>`

- 성공하면 `204 No Content`가 반환됩니다. 이후 그 토큰으로는 요청할 수 없으므로 저장한 토큰을 지우고 로그인하지 않은 화면으로 이동해 주십시오.
- 토큰이 없거나 이미 만료되었거나 유효하지 않으면 401 Unauthorized(`CUSTOMER_UNAUTHORIZED`)가 반환됩니다. 이 경우에도 로그아웃된 것으로 보고 같은 방식으로 처리하면 됩니다.
- 서버의 세션만 삭제하며, 브라우저의 카카오 계정 로그인 상태에는 영향을 주지 않습니다. 따라서 다시 로그인할 때 카카오의 계정 입력 단계가 생략될 수 있습니다.

### GET /api/me/requests

로그인한 사용자가 **모든 매장에서** 신청한 곡의 이력을 최신순으로 반환합니다. 로그인이 필수이며, 로그인하지 않았으면 401 Unauthorized(`CUSTOMER_UNAUTHORIZED`)가 반환됩니다.

요청 헤더: `Authorization: Bearer <세션 토큰>`

| 쿼리 파라미터 | 규칙 |
|---|---|
| `limit` | 선택이며 기본값은 20, 최대 50입니다. |
| `offset` | 선택이며 기본값은 0입니다. |
| `storeId` | 선택입니다. 지정하면 그 매장의 신청만 반환합니다. |

```ts
type TrackRequestEntry = {
  requestId: string;       // 신청 한 건의 식별자입니다. 목록의 key로 사용할 수 있습니다.
  storeId: string;
  storeName: string;
  track: Track;
  requestedAt: number;     // epoch ms
};
```

- 이력에는 **접수된 신청만** 기록됩니다. 쿨타임, 블랙리스트, 카탈로그 밖의 곡 등으로 거절된 신청은 남지 않습니다.
- 재생되었는지 여부는 이력에 포함되지 않습니다.
- `total`은 조건(`storeId`)에 맞는 전체 건수이며, `requests`는 현재 페이지의 결과입니다. `offset`이 `total` 이상이면 에러가 아니라 빈 `requests`를 반환합니다.
- `limit`이 허용 범위를 벗어나거나 `offset`이 음수이거나 `storeId`의 형식이 올바르지 않으면 400 Bad Request(`INVALID_INPUT`)가 반환됩니다.
- 이력은 서버를 재시작해도 유지됩니다.

요청: `GET /api/me/requests?limit=20&offset=0`

응답 `200 OK`:
```json
{
  "total": 2,
  "requests": [
    {
      "requestId": "5f0e7c1a-3b2d-4e8f-9a6b-1c2d3e4f5a6b",
      "storeId": "k3m9x2pq",
      "storeName": "제주대학교 공과대학4호관 414호",
      "track": {
        "id": "0kwrPQkiGVE8KTHalH1uMo",
        "title": "Super Shy",
        "artist": "NewJeans",
        "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
        "duration": 154666,
        "playCount": 924701492,
        "albumId": "4N1fROq2oeyLGAlQ1C1j18",
        "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
        "previewUrl": "https://p.scdn.co/mp3-preview/dab062e2cc708a2680ce84953a3581c5a679a230",
        "valence": 0.0668,
        "arousal": 0.4164
      },
      "requestedAt": 1761650010000
    },
    {
      "requestId": "9d4a2b6c-7e1f-4c3a-8b5d-0f1e2d3c4b5a",
      "storeId": "k3m9x2pq",
      "storeName": "제주대학교 공과대학4호관 414호",
      "track": {
        "id": "1hciAV5LrrTkRV0g0StZ6h",
        "title": "Butter",
        "artist": "방탄소년단",
        "artistIds": ["3Nrfpe0tUJi4K4DXYWgMUX"],
        "duration": 164441,
        "playCount": 1524463769,
        "albumId": "0E4HPJE6DPIc2OUmJ8rTP0",
        "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048512a7ffc5834a6a087a8125e1e",
        "previewUrl": "https://p.scdn.co/mp3-preview/4d63fe1638aa41592706f835bd076443b09d8afa",
        "valence": -0.3664,
        "arousal": 0.4372
      },
      "requestedAt": 1761640000000
    }
  ]
}
```



## 5. 관리자 전용 API

`/admin/login`을 제외한 모든 요청에는 관리자 토큰을 `Authorization: Bearer <token>` 헤더로 보내야 합니다. 관리자 화면에서 대기열과 설정을 표시할 때에는 공개 API의 `GET /state`, `GET /catalog/config`, `GET /catalog`를 그대로 사용하며, 이때는 관리자 토큰을 보내지 않아도 됩니다.

### POST /admin/login

토큰 없이 호출합니다. 관리자 비밀번호는 매장마다 다릅니다. 비밀번호가 올바르지 않으면 401 Unauthorized(`INVALID_CREDENTIALS`)가 반환됩니다.

요청:
```json
{ "password": "admin-password" }
```

응답 `200 OK`:
```json
{ "token": "mock-admin-token" }
```

관리자 세션은 매장별로 하나만 유효합니다. 같은 매장에서 새로 로그인하면 이전에 발급된 토큰은 무효가 되며(다른 매장의 토큰에는 영향이 없습니다), 서버를 재시작하면 모든 토큰이 무효가 됩니다. 무효한 토큰으로 요청하면 401 Unauthorized(`UNAUTHORIZED`)가 반환됩니다. 이 응답을 받으면 재생을 중단하고 로그인 화면으로 이동시켜 주십시오. 다른 기기에서 로그인하여 이전 세션이 무효가 된 경우에도 같은 응답이 반환됩니다.

### PUT /admin/catalog/config

점주가 카탈로그 설정(`CatalogConfig`)을 저장합니다. 서버가 요청한 영역 안에서 블랙리스트에 걸린 곡을 뺀 뒤 `randomSeed`로 정해지는 순서대로 곡을 뽑아 새 카탈로그를 만들고, 그 결과를 응답합니다. 영역의 입력 방식은 두 가지이며 `mode`로 구분합니다. 모든 좌표는 [-1, 1] 범위이고, 곡의 `arousal` 값은 Energy입니다.

#### mode: seeds (기준곡 방식)

요청:
```json
{
  "mode": "seeds",
  "seedTrackIds": ["0kwrPQkiGVE8KTHalH1uMo", "5nvRWKWqHFMAxAxPTzDr0R", "0Q5VnK2DYzRyfqQRJuUtvi"],
  "blacklist": { "trackIds": ["02wk5BttM0QL38ERjLPQJB"], "artistIds": ["6YVMFz59CuY7ngCxTxjpxE"] },
  "n": 30,
  "randomSeed": 1234567890
}
```

- `seedTrackIds`는 22자리 영숫자 Spotify ID의 배열입니다. 중복을 제거한 뒤 서로 다른 기준곡이 **최소 3곡, 최대 `n`곡**이어야 합니다.
- 데이터셋에 없는 기준곡이 하나라도 있으면 400 Bad Request(`INVALID_INPUT`)입니다.
- 영역은 기준곡 좌표의 볼록 껍질(Convex Hull)에 반지름 0.1의 원형 버퍼를 적용한 모양입니다. 기준곡이 일직선이면 캡슐 모양, 모두 같은 좌표이면 원이 됩니다.

#### mode: range (범위 방식)

요청:
```json
{
  "mode": "range",
  "valenceMin": -0.5,
  "valenceMax": 0.5,
  "energyMin": -0.2,
  "energyMax": 0.8,
  "blacklist": { "trackIds": [], "artistIds": [] },
  "n": 30,
  "randomSeed": 1234567890
}
```

- `valenceMin`, `valenceMax`, `energyMin`, `energyMax`는 모두 [-1, 1] 범위의 유한한 숫자여야 합니다. 최솟값과 최댓값이 같아도 되지만, 최솟값이 최댓값보다 크면 안 됩니다. 문자열로 쓴 숫자는 허용되지 않습니다.
- 영역은 버퍼가 없는 사각형입니다.

#### 블랙리스트

- `blacklist`는 두 방식 모두 필수이며, `trackIds`와 `artistIds`도 필수입니다. 제외할 것이 없으면 빈 배열(`[]`)을 보냅니다. 설정 전체를 교체하므로, 기존 블랙리스트를 유지하려면 항상 현재 블랙리스트 전체를 보내야 합니다.
- 두 배열 모두 22자리 영숫자 Spotify ID의 배열이며, 중복은 제거됩니다. 개수 제한은 없습니다.
- 데이터셋에 없는 곡이나 아티스트의 ID가 하나라도 있으면 400 Bad Request(`INVALID_INPUT`)입니다.
- 곡 자신의 ID가 `blacklist.trackIds`에 있거나, 곡의 참여 아티스트(`Track.artistIds`) 중 한 명이라도 `blacklist.artistIds`에 있으면 그 곡은 후보에서 제외됩니다. 피처링으로 참여한 곡도 제외됩니다.
- 기준곡이 블랙리스트에 걸리면(곡 자신 또는 참여 아티스트) 400 Bad Request(`INVALID_INPUT`)입니다.
- 블랙리스트 때문에 후보가 줄어 `status`가 `insufficient-candidates`나 `empty`가 될 수 있습니다.

#### 공통 규칙

- `n`은 필수이며 1~100 범위의 정수입니다. 영역 안에서 뽑을 곡 수입니다.
- `randomSeed`는 필수이며 0 이상 4294967296 미만의 정수입니다. 클라이언트가 정하며, 서버는 이 값과 곡 ID로 후보마다 점수를 매겨 낮은 곡부터 뽑습니다. 값이 없거나 범위를 벗어나거나 정수가 아니면 400 Bad Request(`INVALID_INPUT`)입니다.
- 알 수 없는 필드와 `mode`가 없거나 알 수 없는 값이면 400 Bad Request(`INVALID_INPUT`)입니다.
- 영역의 경계는 포함합니다. 부동소수점 오차는 `1e-12`까지 허용합니다.
- 곡은 다음과 같이 뽑습니다. 영역 안의 곡에서 블랙리스트에 걸린 곡을 뺀 것이 후보입니다. 후보마다 `randomSeed`와 곡 ID로 정해지는 점수를 매겨 낮은 곡부터 뽑습니다. `seeds` 방식은 기준곡을 반드시 포함하고, 나머지를 후보에서 이 순서대로 중복 없이 채웁니다. `range` 방식은 후보 전체에서 뽑습니다. 결과는 뽑힌 곡을 재생 수(`playCount`)가 많은 순으로 정렬한 것이며, 재생 수가 같으면 곡 ID순입니다.
- 영역 밖의 곡으로 부족한 수를 채우지 않습니다. 후보가 `n`곡보다 적으면 있는 만큼만 반환합니다.
- 같은 요청(`randomSeed` 포함)을 보내면 곡 데이터가 바뀌지 않는 한 항상 같은 곡이 같은 순서로 뽑힙니다. 다른 곡을 뽑고 싶으면 `randomSeed`를 바꿔서 요청해 주십시오. 미리보기(`POST /admin/catalog/preview`)로 본 결과를 그대로 확정하려면 같은 요청 본문으로 `PUT /admin/catalog/config`를 호출합니다.
- 요청이 올바르지 않으면 400이 반환되고 기존 카탈로그와 설정은 그대로 유지됩니다. 설정을 DB에 저장하지 못하면 500 Internal Server Error(`INTERNAL_ERROR`)가 반환되며, 이때도 기존 카탈로그와 설정은 그대로 유지됩니다.
- 성공하면 설정이 DB에 저장되고, 카탈로그가 새 곡들로 교체되며 `catalogHash`가 바뀝니다. 이미 대기열에 들어간 곡, 재생 중인 곡, 곡 쿨타임은 유지됩니다. 대기열의 곡은 새 카탈로그에 없거나 블랙리스트에 걸려도 순서대로 재생됩니다.

응답 `200 OK` (`CatalogResult<TrackWithContext>`):

| 필드 | 설명 |
|---|---|
| `tracks` | 새 카탈로그입니다. 형식과 순서는 `GET /catalog`와 같습니다(`TrackWithContext[]`). 관리자 응답에서는 `myRating`이 항상 `null`입니다. |
| `status` | `complete`는 `n`곡을 모두 채운 경우, `insufficient-candidates`는 후보가 `n`곡보다 적어 일부만 채운 경우, `empty`는 후보가 없어 0곡인 경우입니다. |
| `candidateCount` | 기준곡을 포함한 영역 안의 고유 후보 곡 수입니다. 블랙리스트에 걸린 곡은 세지 않습니다. |

`status`가 `empty`이면 카탈로그가 비어 있어 고객이 곡을 신청할 수 없고 `GET /admin/fallback-track`은 409 Conflict(`NO_TRACKS`)를 반환합니다. 관리자 화면에서 영역이나 블랙리스트를 다시 설정하도록 안내해 주십시오.

후보가 1곡뿐인 영역을 요청했을 때의 응답은 다음과 같습니다.
```json
{
  "tracks": [
    {
      "id": "0kwrPQkiGVE8KTHalH1uMo",
      "title": "Super Shy",
      "artist": "NewJeans",
      "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
      "duration": 154666,
      "playCount": 924701492,
      "albumId": "4N1fROq2oeyLGAlQ1C1j18",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
      "previewUrl": "https://p.scdn.co/mp3-preview/dab062e2cc708a2680ce84953a3581c5a679a230",
      "valence": 0.0668,
      "arousal": 0.4164,
      "requestStatus": "available",
      "myRating": null
    }
  ],
  "status": "insufficient-candidates",
  "candidateCount": 1
}
```

후보가 없는 경우의 응답은 다음과 같습니다.
```json
{ "tracks": [], "status": "empty", "candidateCount": 0 }
```

### POST /admin/catalog/preview

설정을 저장하기 전에 결과를 미리 봅니다. 점주가 영역과 블랙리스트를 조정하면서 어떤 곡들이 뽑히는지 살펴보는 용도입니다. **현재 설정, 카탈로그, 대기열을 변경하지 않으며 DB에도 저장하지 않습니다.** 확정은 `PUT /admin/catalog/config`로 합니다.

요청 본문은 `PUT /admin/catalog/config`와 같은 `CatalogConfig`이며, 규칙도 같습니다. 규칙에 맞지 않으면 400 Bad Request(`INVALID_INPUT`)입니다.

응답 `200 OK` (`CatalogResult<Track>`): `tracks`가 `Track[]`이며 미리보기에는 곡의 신청 상태와 평가가 필요하지 않아 `requestStatus`와 `myRating`이 포함되지 않습니다. 나머지 필드는 `PUT /admin/catalog/config`의 응답과 같습니다. 같은 요청 본문으로 이후 `PUT /admin/catalog/config`를 호출하면 곡 데이터가 바뀌지 않는 한 같은 곡이 같은 순서로 확정됩니다.

- 각 곡에 `valence`와 `arousal`이 포함되어 있으므로 결과를 사분면 위에 점으로 표시할 수 있습니다.
- 클릭이나 드래그마다 호출하지 말고 150~300ms 디바운스를 적용해 주십시오. 새 요청을 보낼 때에는 이전 요청을 취소하는 것을 권장합니다.

요청:
```json
{
  "mode": "range",
  "valenceMin": -0.5,
  "valenceMax": 0.5,
  "energyMin": -0.2,
  "energyMax": 0.8,
  "blacklist": { "trackIds": [], "artistIds": [] },
  "n": 30,
  "randomSeed": 1234567890
}
```

응답 `200 OK`:
```json
{
  "tracks": [
    {
      "id": "0kwrPQkiGVE8KTHalH1uMo",
      "title": "Super Shy",
      "artist": "NewJeans",
      "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
      "duration": 154666,
      "playCount": 924701492,
      "albumId": "4N1fROq2oeyLGAlQ1C1j18",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
      "previewUrl": "https://p.scdn.co/mp3-preview/dab062e2cc708a2680ce84953a3581c5a679a230",
      "valence": 0.0668,
      "arousal": 0.4164
    }
  ],
  "status": "insufficient-candidates",
  "candidateCount": 1
}
```

### GET /admin/fallback-track

대기열이 비어 있을 때 자동으로 재생할 곡을 한 곡 받아옵니다. 카탈로그 전체에서 **지금 신청 가능한 곡**(대기 중인 곡, 재생 중인 곡, 최근 30분 이내에 재생된 곡을 제외한 곡) 중 무작위로 선택합니다. 신청 가능한 곡이 없으면 가장 오래전에 재생된 곡을 반환합니다.

- 응답은 `TrackWithContext` 객체 하나입니다. 신청할 수 있는 곡이 없어 가장 오래전에 재생된 곡을 반환하는 경우에는 `requestStatus`가 `available`이 아닐 수 있습니다. 관리자 응답에서는 `myRating`이 항상 `null`입니다.
- 서버의 상태를 변경하지 않습니다. 반환된 곡을 재생하려면 이어서 `PUT /admin/now-playing`으로 보고해야 합니다.
- 카탈로그에 곡이 하나도 없으면 409 Conflict(`NO_TRACKS`)가 반환됩니다.

응답 `200 OK`:
```json
{
  "id": "0kwrPQkiGVE8KTHalH1uMo",
  "title": "Super Shy",
  "artist": "NewJeans",
  "artistIds": ["6HvZYsbFfjnjFrWF950C9d"],
  "duration": 154666,
  "playCount": 924701492,
  "albumId": "4N1fROq2oeyLGAlQ1C1j18",
  "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048510744690248ef3ba7b776ea7b",
  "previewUrl": "https://p.scdn.co/mp3-preview/dab062e2cc708a2680ce84953a3581c5a679a230",
  "valence": 0.0668,
  "arousal": 0.4164,
  "requestStatus": "available",
  "myRating": null
}
```

### PUT /admin/now-playing

관리자 클라이언트가 **지금 재생하려는 곡을 서버에 보고**합니다. 서버는 보고된 곡이 규칙에 맞는지 판단하여 재생 상태를 기록하며, 다음 곡을 대신 결정하지 않습니다. 어떤 곡을 재생할지는 클라이언트가 결정합니다.

요청:
```json
{ "id": "1hciAV5LrrTkRV0g0StZ6h" }
```

서버는 보고된 곡을 아래 규칙으로 처리하며, 위에서부터 먼저 해당하는 규칙이 적용됩니다.

| 보고된 곡 | 처리 |
|---|---|
| 데이터셋에 없는 곡 | 404 Not Found(`TRACK_NOT_FOUND`)가 반환됩니다. |
| 현재 `nowPlaying`과 같은 곡 | 다시 재생으로 처리합니다. `startedAt`만 갱신하고 대기열은 변경하지 않습니다. |
| 대기열이 비어 있지 않고, 맨 앞의 곡 | 대기열에서 제거하고 `source: "request"`로 기록합니다. |
| 대기열이 비어 있지 않고, 맨 앞이 아닌 곡 | 409 Conflict(`NOT_NEXT_IN_QUEUE`)가 반환됩니다. `GET /state`를 다시 호출한 뒤 맨 앞의 곡으로 재시도해 주십시오. |
| 대기열이 비어 있고, 카탈로그 안의 곡 | `source: "fallback"`으로 기록합니다. |
| 대기열이 비어 있고, 블랙리스트에 걸린 곡 | 403 Forbidden(`BLACKLISTED`)이 반환됩니다. |
| 대기열이 비어 있고, 그 밖에 카탈로그에 없는 곡 | 403 Forbidden(`OUT_OF_CATALOG`)이 반환됩니다. |

- 이 호출 시점이 해당 곡의 **곡 쿨타임 시작 시각**이 됩니다.
- 건너뛰기는 다음에 재생할 곡을 보고하는 것으로 처리합니다.
- 요청 형식이 올바르지 않으면 400 Bad Request(`INVALID_INPUT`)가 반환됩니다.

응답 `200 OK`:
```json
{
  "nowPlaying": {
    "track": {
      "id": "1hciAV5LrrTkRV0g0StZ6h",
      "title": "Butter",
      "artist": "방탄소년단",
      "artistIds": ["3Nrfpe0tUJi4K4DXYWgMUX"],
      "duration": 164441,
      "playCount": 1524463769,
      "albumId": "0E4HPJE6DPIc2OUmJ8rTP0",
      "albumThumbUrl": "https://i.scdn.co/image/ab67616d000048512a7ffc5834a6a087a8125e1e",
      "previewUrl": "https://p.scdn.co/mp3-preview/4d63fe1638aa41592706f835bd076443b09d8afa",
      "valence": -0.3664,
      "arousal": 0.4372,
      "requestStatus": "now-playing",
      "myRating": null
    },
    "startedAt": 1761650100000,
    "source": "request"
  }
}
```

클라이언트 유의 사항은 다음과 같습니다.
- **보고가 성공한 뒤에 재생해 주십시오.** 보고가 실패하면 재생하지 않고 재시도합니다. 이 순서를 지키면 클라이언트가 중간에 종료되어도 서버의 상태와 실제 재생이 어긋나지 않습니다.
- **다음에 재생할 곡은 클라이언트가 결정합니다.** 대기열이 있으면 맨 앞의 곡을, 비어 있으면 `GET /admin/fallback-track`으로 받은 곡을 재생합니다.
- **곡이 끝났는지는 클라이언트가 판단합니다.** SDK의 `player_state_changed` 이벤트는 중복으로 발생할 수 있으므로, 곡 단위로 종료 처리를 한 번만 수행해 주십시오. 종료 처리가 중복되면 대기열의 곡이 재생되지 않고 건너뛰어질 수 있으며, 서버는 이를 구별할 수 없습니다. 종료를 판정하는 조건은 Spotify 문서의 `WebPlaybackState`를 참고해 확인해 주십시오.

### DELETE /admin/queue/:queueId

대기열에서 곡을 제거합니다. 요청 본문과 응답 본문은 없습니다.

- 성공하면 `204 No Content`가 반환되며, 존재하지 않는 `queueId`는 404 Not Found(`QUEUE_ITEM_NOT_FOUND`)가 반환됩니다.
- 재생되지 않고 제거된 곡에는 곡 쿨타임이 적용되지 않으며, 해당 신청자는 다시 곡을 신청할 수 있습니다.

### Spotify 로그인

Spotify 로그인(OAuth PKCE)과 토큰 관리는 Frontend에서 직접 처리하며, 백엔드는 Spotify 사용자 토큰을 다루지 않습니다. Web Playback SDK를 사용하려면 Spotify Premium 계정이 필요합니다. 이 로그인은 점주의 재생용이며, 고객의 서비스 로그인(카카오, 4절)과는 별개입니다.

### 관리자 재접속 절차

관리자 클라이언트가 예기치 않게 종료되었다가 다시 접속하는 경우의 절차입니다. 고객이 신청한 곡이 중간에 끊긴 것으로 간주하여, 해당 곡을 **처음부터 다시 재생**합니다.

1. 관리자 화면을 열고 Spotify Web Playback SDK를 초기화한 뒤, `GET /state`로 서버의 현재 상태를 읽습니다. 관리자 토큰이 무효하면 먼저 로그인합니다.
2. 브라우저의 자동재생 정책 때문에 사용자 조작 없이는 소리를 낼 수 없습니다. "재생 재개" 버튼을 표시하고, 사용자가 누르면 아래 표에 따라 재생할 곡을 정합니다.

| 서버 상태 | 재생할 곡 |
|---|---|
| `nowPlaying.source`가 `"request"` | `nowPlaying`의 곡을 다시 재생합니다. |
| `nowPlaying.source`가 `"fallback"`이고 대기열이 비어 있지 않음 | 대기열의 맨 앞 곡을 재생합니다. 자동 재생 곡은 다시 재생하지 않습니다. |
| `nowPlaying.source`가 `"fallback"`이고 대기열이 비어 있음 | `nowPlaying`의 곡을 다시 재생합니다. |
| `nowPlaying`이 `null` | 대기열이 비어 있지 않으면 맨 앞 곡을, 비어 있으면 `GET /admin/fallback-track`으로 받은 곡을 재생합니다. |

3. 정한 곡을 `PUT /admin/now-playing`으로 보고하고, 성공하면 처음부터 재생합니다.
4. 이후에는 곡이 끝날 때마다 같은 방식으로(대기열의 맨 앞 곡 또는 fallback 곡을 보고한 뒤 재생) 진행합니다.

유의 사항은 다음과 같습니다.
- 곡이 정상적으로 끝난 직후, 다음 곡을 보고하기 전에 종료된 경우에는 서버가 이를 구별할 수 없습니다. 이 경우 이미 끝난 곡이 처음부터 다시 재생될 수 있습니다.



## 6. 동작 규칙 요약

- **재생 주도권:** 다음에 재생할 곡은 관리자 클라이언트가 결정하고 `PUT /admin/now-playing`으로 서버에 보고합니다. 서버는 보고된 곡을 검증하고 기록합니다.
- **곡 쿨타임:** 곡이 대기 중이거나 재생 중이거나, 재생이 시작된 지 30분 이내이면 신청할 수 없습니다. 재생 시작 시각은 `PUT /admin/now-playing`으로 재생이 보고된 시점입니다. 30분 값은 서버 환경변수로 조정할 수 있습니다.
- **사용자당 대기 곡 수:** 로그인한 사용자는 매장마다 대기열에 곡을 하나만 둘 수 있습니다(`MY_REQUEST_PENDING`). 곡의 재생이 시작되어 대기열에서 빠지면 곧바로 다음 곡을 신청할 수 있습니다. 재생 중인 곡은 "대기 중"으로 간주하지 않으므로, 내 곡이 재생되는 동안에도 다음 곡을 신청할 수 있습니다.
- **설정 변경:** 이미 대기열에 들어간 곡은 설정이 변경되어 새 카탈로그에서 빠지거나 블랙리스트에 걸려도 유지되며, 순서대로 재생됩니다. 이에 따라 대기열의 맨 앞 곡은 카탈로그에 없거나 블랙리스트에 걸려도 `PUT /admin/now-playing`으로 보고할 수 있습니다.
- **관리자 세션:** 한 매장에서 한 번에 하나의 관리자 세션만 유효합니다. 같은 매장에서 새로 로그인하면 이전 세션의 토큰은 무효가 됩니다.
- **관리자 탭 종료:** 관리자 탭이 닫히면 재생이 중단되고 재생 보고(`PUT /admin/now-playing`)도 이루어지지 않습니다. 이 경우 고객 화면에는 마지막 `nowPlaying`이 그대로 표시되며, 관리자가 재접속하면 "관리자 재접속 절차"에 따라 복구합니다.
- **일시정지 미지원:** 서버가 재생 위치를 추적하지 않으므로 MVP에서는 일시정지를 지원하지 않습니다. 관리자 화면에서 일시정지 기능을 제공하지 않는 것을 권장하며, 건너뛰기는 다음에 재생할 곡을 `PUT /admin/now-playing`으로 보고하는 방식으로 처리합니다.
- **곡 평가:** 고객은 매장마다 곡 하나에 추천(`1`) 또는 비추천(`-1`)을 하나만 남길 수 있고, 다시 평가하면 값이 바뀝니다. 새 평가는 그 매장에서 재생 중인 곡에만 남길 수 있으며, 취소한 곡을 포함해 이미 평가한 곡은 재생 중이 아니어도 바꿀 수 있습니다. 수집한 평가는 아직 카탈로그 생성에 사용하지 않습니다.
- **초기 카탈로그:** 한 번도 설정하지 않은 매장은 카탈로그가 비어 있습니다(`GET /catalog/config`는 `null`, `GET /catalog`는 `[]`). 해당 매장의 점주가 `PUT /admin/catalog/config`로 설정해야 고객이 곡을 신청할 수 있습니다. 설정한 매장은 서버를 시작할 때 저장된 설정으로 카탈로그를 다시 만들며, 곡 데이터가 같으면 재시작 전과 같은 카탈로그(같은 `catalogHash`)입니다. 저장된 설정의 형식이 올바르지 않거나, 곡 데이터가 갱신되어 기준곡이 데이터셋에 없거나 블랙리스트에 걸리면 그 매장은 설정하지 않은 매장처럼 빈 카탈로그로 시작하며, 점주가 다시 설정해야 합니다. 블랙리스트의 곡이나 아티스트가 데이터셋에 없는 것만으로는 설정이 무효가 되지 않으며, 그 항목만 무시됩니다.
- **고객 세션:** 로그인하면 30일 동안 유효한 세션이 발급되며, 활동해도 연장되지 않습니다. 같은 사용자가 여러 기기에서 동시에 로그인할 수 있습니다.
- **데이터 보관:** 대기열, 곡 재생 기록(곡 쿨타임), 관리자 토큰은 메모리에만 있어 서버를 재시작하면 초기화됩니다. 사용자 정보, 고객 세션, 신청 이력, 곡 평가, 카탈로그 설정(영역, 블랙리스트, `n`, `randomSeed`)은 DB에 저장되어 재시작 후에도 유지됩니다. 곡 평가는 서버를 시작할 때 DB에서 모두 읽어 메모리에 올려 두므로, 읽지 못하면 서버가 시작되지 않습니다.

## 7. 미정 사항 및 변경 가능성

| 항목 | 상태 |
|---|---|
| 추천 방식 | 영역 안에서 블랙리스트에 걸린 곡을 뺀 뒤 클라이언트가 정한 `randomSeed`로 결정되는 순서대로 뽑는 방식이며, 곡 좌표는 ReccoBeats의 Valence/Energy를 사용합니다. 세부 구현이 바뀌어도 API 구조는 동일합니다. |
| 곡 쿨타임 30분 | 서버 환경변수입니다. 값이 변경되어도 API 구조는 동일합니다. |
| 카카오 `redirectUri` | 개발 환경과 배포 환경의 값을 Frontend와 Backend가 합의해 서버 환경변수와 카카오 콘솔에 일치시켜야 합니다. |
| 에러 code 이름 | 초안 상태이며, 합의 후 확정합니다. |
| 예시의 곡 정보 | 곡의 필드는 실제 DB(`tracks_v5`)의 곡에서 가져온 값입니다. `requestStatus`, `myRating`, 대기열, 시각처럼 서버의 상태와 사용자에 따라 달라지는 값은 예시를 위해 정한 값입니다. |

### Frontend 연동 시 확인할 사항

- 영역 입력 화면(기준곡 방식과 범위 방식), 결과의 `status`별 안내(`complete`, `insufficient-candidates`, `empty`) 표시
- `randomSeed` 생성(0 이상 2^32 미만의 정수). 영역과 블랙리스트를 조정하며 미리보고 확정할 때는 같은 값을 쓰고, 다른 곡을 보고 싶을 때(다시 뽑기)는 새 값을 만듭니다.
- 카탈로그 변경을 `GET /state`의 `catalogHash`로 감지하는 폴링 처리
- 로그인 흐름(`state` 검증, `code` 전달, 토큰 저장)과 `401 CUSTOMER_UNAUTHORIZED` 수신 시 로그인 화면 이동
- 곡 평가 버튼(`myRating` 표시, 평가 가능 여부 판단, 저장과 취소 후 화면 갱신, `409 NOT_NOW_PLAYING` 처리)
- `blacklisted` 상태 표시와 `403 BLACKLISTED` 처리
- `Artist` 프로필 사진의 크기 선택(필요한 크기가 없을 때 다른 크기나 기본 이미지로 대체)
- 검색 화면의 곡, 아티스트, 앨범 칩 전환(`GET /search`, `GET /search/artists`, `GET /search/albums`). 기본은 곡입니다.
- 아티스트, 앨범 상세 화면(`GET /artists/:id`, `GET /albums/:id`)의 곡 목록을 `totalTracks`까지 나누어 불러오기

### 알려진 한계

- **세션 토큰 보관:** 세션 토큰은 브라우저에 저장되므로 탈취되면 만료되기 전까지 다른 곳에서 사용될 수 있습니다. 모든 기기에서 한 번에 로그아웃하는 기능은 제공하지 않습니다.
- **신청 이력 저장:** 신청 이력은 부가 정보로, 서버의 일시적인 DB 오류 시 저장에 실패할 수 있습니다. 이 경우에도 신청 자체는 성공하며 해당 건만 이력에서 빠집니다.
