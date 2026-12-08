import { randomUUID } from 'node:crypto';
import { ApiError } from './errors.js';
import type { Library } from './library/library.js';
import type { TrackRatings } from './ratings/trackRatings.js';
import type { Track } from './library/track.js';
import type { Album } from './library/album.js';
import type { Artist } from './library/artist.js';
import { CatalogConfigError, type CatalogConfig, type ExpandedCatalogConfig } from './catalog/catalogConfig.js';
import { checkBlacklistIds, createCatalog, EMPTY_CATALOG_HASH, type Catalog } from './catalog/catalog.js';
import { updateStoreCatalogConfig } from './db/storeRepository.js';
import { createRunExclusive } from './runExclusive.js';

type PlaySource = 'request' | 'fallback';

export type RequestStatus =
    | 'available'
    | 'blacklisted'
    | 'out-of-catalog'
    | 'already-queued'
    | 'now-playing'
    | 'recently-played';

/**
 * 매장 응답으로 나가는 곡입니다. 곡 자체(Track)에 매장과 사용자라는 맥락에서 정해지는 값을 붙인 것입니다.
 * requestStatus는 이 매장에서의 신청 상태(매장 기준)이고, myRating은 요청한 사용자의 평가(사용자 기준)입니다.
 * myRating은 추천인 경우 1, 비추천인 경우 -1, 취소한 경우 0, 평가한 적이 없거나 로그인하지 않았으면 null입니다.
 */
export type TrackWithContext = Track & { requestStatus: RequestStatus; myRating: -1 | 0 | 1 | null };

/** 서버가 저장하는 대기열의 한 곡입니다. userId는 서버 안에서만 쓰고 응답으로 내보내지 않습니다. */
type QueueEntryServer = { queueId: string; track: Track; requestedAt: number; userId: string };

/** 응답으로 나가는 대기열의 한 곡입니다. API 명세의 QueueEntry에 해당합니다. */
export type QueueEntry = { queueId: string; track: TrackWithContext; requestedAt: number; mine: boolean };

/** 서버가 저장하는 재생 중인 곡입니다. 곡은 Track으로 저장하고, 응답을 만들 때 맥락을 붙입니다. */
type NowPlayingEntryServer = { track: Track; startedAt: number; source: PlaySource };

/** 응답으로 나가는 재생 중인 곡입니다. API 명세의 NowPlayingEntry에 해당합니다. */
export type NowPlayingEntry = { track: TrackWithContext; startedAt: number; source: PlaySource };

/** GET /state 응답의 모양입니다. */
export type StoreState = {
    serverTime: number;
    /** 현재 카탈로그의 곡 목록에서 계산한 값입니다. 이 값이 바뀌었으면 GET /catalog를 다시 호출해야 합니다. */
    catalogHash: string;
    nowPlaying: NowPlayingEntry | null;
    queue: QueueEntry[];
};

export interface StoreOptions {
    id: string;
    name: string;
    /** `scrypt$N$r$p$salt$hash` 형식의 관리자 비밀번호 해시입니다. */
    adminPasswordHash: string;
    /** 곡이 재생되기 시작한 뒤 다시 신청할 수 없는 시간(ms)입니다. */
    trackCooldownMs: number;
    /** 현재 시각(epoch ms)을 돌려주는 함수입니다. 시간에 의존하는 동작을 테스트할 때 활용할 수 있습니다. */
    now?: () => number;
    /** 0 이상 1 미만의 난수를 돌려주는 함수입니다. 폴백 곡을 무작위로 고르는 동작을 테스트할 때 활용할 수 있습니다. */
    random?: () => number;
    /** DB에 저장된 카탈로그 설정입니다. 있으면 이 설정으로 카탈로그를 다시 만듭니다. */
    catalogConfig?: CatalogConfig | null;
}

/**
 * 매장 하나의 상태와 규칙입니다. 카탈로그 설정은 DB에 저장되어 재시작 후에도 유지되고, 그 밖의 상태는 재시작하면 초기화됩니다.
 * 검사와 변경 사이에 await를 두지 않으면 Node의 싱글 스레드 덕분에 락 없이도 안전하므로, 이 클래스의 메서드는 동기로 유지합니다.
 * DB에 저장해야 하는 setCatalogConfig만 비동기이며, 매장마다 한 번에 하나씩 실행합니다.
 */
export class Store {
    readonly id: string;
    readonly name: string;
    readonly adminPasswordHash: string;
    private readonly trackCooldownMs: number;
    private readonly now: () => number;
    private readonly random: () => number;

    /** 현재 카탈로그입니다. 설정하기 전이면 null이며, 이때는 블랙리스트에 걸리는 곡이 없고 모든 곡이 카탈로그 밖입니다. */
    private catalog: Catalog | null = null;
    /** setCatalogConfig를 한 번에 하나씩 실행해서 DB와 메모리의 마지막 설정이 어긋나지 않게 합니다. */
    private readonly runExclusive = createRunExclusive();
    private queue: QueueEntryServer[] = [];
    private nowPlaying: NowPlayingEntryServer | null = null;
    /** 곡별로 마지막에 재생이 시작된 시각입니다. */
    private readonly playedAt = new Map<string, number>();
    /** 다음에 만들 대기열 항목의 번호입니다. queueId는 q1, q2, ...로 매장 안에서 올라갑니다. */
    private nextQueueNumber = 1;
    /** 현재 유효한 관리자 토큰입니다. 매장당 하나만 유지하므로 새로 로그인하면 이전 토큰은 무효가 됩니다. */
    private adminToken: string | null = null;

    constructor(
        private readonly library: Library,
        private readonly trackRatings: TrackRatings,
        options: StoreOptions,
    ) {
        this.id = options.id;
        this.name = options.name;
        this.adminPasswordHash = options.adminPasswordHash;
        this.trackCooldownMs = options.trackCooldownMs;
        this.now = options.now ?? Date.now;
        this.random = options.random ?? Math.random;
        if (options.catalogConfig) {
            // 곡 데이터를 다시 올려 기준곡이 없어지거나 블랙리스트에 걸리면 이 매장만 설정 없이 시작합니다. DB 값은 바꾸지 않습니다.
            try {
                this.catalog = createCatalog(library, options.catalogConfig);
            } catch (error) {
                if (!(error instanceof CatalogConfigError)) throw error;
                console.error(`매장(${this.id})의 저장된 카탈로그 설정으로 카탈로그를 만들 수 없어 설정하지 않은 상태로 시작합니다.`, error);
            }
        }
    }

    /** 새 관리자 토큰을 발급하고, 이전에 발급한 토큰은 무효로 만듭니다. 비밀번호 확인은 호출하는 쪽에서 마쳐야 합니다. */
    issueAdminToken(): string {
        this.adminToken = randomUUID();
        return this.adminToken;
    }

    /** 현재 유효한 관리자 토큰인지 확인합니다. */
    isAdminToken(token: string): boolean {
        return this.adminToken !== null && token === this.adminToken;
    }

    /**
     * PUT /admin/catalog/config: 형식이 검증된 설정으로 카탈로그를 만든 뒤에 상태를 바꿉니다.
     * 기준곡이나 블랙리스트의 곡, 아티스트가 라이브러리에 없거나 기준곡이 블랙리스트에 걸리면 CatalogConfigError를 던지며, 이때 상태는 바뀌지 않습니다.
     * 설정을 DB에 먼저 저장하고, 성공하면 상태를 바꾸므로 저장에 실패하면 상태는 바뀌지 않습니다.
     * 대기열, 재생 중인 곡, 곡 쿨타임은 그대로 둡니다.
     */
    async setCatalogConfig(config: CatalogConfig): Promise<Pick<Catalog, 'status' | 'candidateCount'> & { tracks: TrackWithContext[] }> {
        checkBlacklistIds(this.library, config.blacklist);
        const catalog = createCatalog(this.library, config);
        await this.runExclusive(this.id, async () => {
            await updateStoreCatalogConfig(this.id, config);
            this.catalog = catalog;
        });
        return { tracks: this.getCatalog(), status: catalog.status, candidateCount: catalog.candidateCount };
    }

    /** 미리보기: 설정으로 만들어질 카탈로그를 돌려줍니다. 상태는 바꾸지 않습니다. */
    previewCatalog(config: CatalogConfig): Pick<Catalog, 'tracks' | 'status' | 'candidateCount'> {
        checkBlacklistIds(this.library, config.blacklist);
        const catalog = createCatalog(this.library, config);
        return { tracks: catalog.tracks, status: catalog.status, candidateCount: catalog.candidateCount };
    }

    /**
     * GET /catalog/config: 현재 설정의 곡 ID와 아티스트 ID를 객체로 펼쳐 돌려줍니다. 설정하기 전이면 null입니다.
     * 저장된 설정을 복원한 경우 블랙리스트에 라이브러리에 없는 곡이나 아티스트가 있을 수 있으며, 이들은 응답에서 뺍니다.
     */
    getCatalogConfig(): ExpandedCatalogConfig | null {
        if (this.catalog === null) return null;
        const { config } = this.catalog;
        const blacklist = {
            tracks: config.blacklist.trackIds.flatMap(id => this.library.getTrack(id) ?? []),
            artists: config.blacklist.artistIds.flatMap(id => this.library.getArtist(id) ?? []),
        };
        if (config.mode === 'range') return { ...config, blacklist };
        const { seedTrackIds, ...rest } = config;
        // 카탈로그를 만들 때 기준곡이 모두 있는지 확인했으므로 getTrack이 undefined를 돌려주지 않습니다.
        return { ...rest, seedTracks: seedTrackIds.map(id => this.library.getTrack(id)!), blacklist };
    }

    /** DELETE /admin/queue/:queueId: 대기열에서 곡을 제거합니다. 재생된 것이 아니므로 곡 쿨타임은 적용하지 않습니다. */
    removeQueueItem(queueId: string): void {
        const index = this.queue.findIndex(entry => entry.queueId === queueId);
        if (index === -1) throw new ApiError(404, 'QUEUE_ITEM_NOT_FOUND', '존재하지 않는 대기열 항목입니다.');
        this.queue.splice(index, 1);
    }

    /** 곡의 신청 상태를 정합니다. 여러 상태에 해당하면 아래 순서에서 가장 앞선 하나를 돌려줍니다. */
    statusOf(track: Track): RequestStatus {
        if (this.nowPlaying?.track.id === track.id) return 'now-playing';
        if (this.queue.some(entry => entry.track.id === track.id)) return 'already-queued';
        if (this.catalog?.isBlacklisted(track)) return 'blacklisted';
        if (!this.catalog?.has(track.id)) return 'out-of-catalog';
        const startedAt = this.playedAt.get(track.id);
        if (startedAt !== undefined && this.now() - startedAt < this.trackCooldownMs) return 'recently-played';
        return 'available';
    }

    /** 곡에 신청 상태와 userId 사용자의 평가를 붙여 응답용 곡으로 만듭니다. userId가 없으면(로그인하지 않았거나 관리자 응답) myRating은 null입니다. */
    private withContext(track: Track, userId?: string): TrackWithContext {
        const rating = userId === undefined ? undefined : this.trackRatings.get(this.id, userId, track.id);
        return { ...track, requestStatus: this.statusOf(track), myRating: rating ?? null };
    }

    /** 저장된 재생 중인 곡을 응답용으로 바꿉니다. */
    private toNowPlayingEntry(entry: NowPlayingEntryServer, userId?: string): NowPlayingEntry {
        return { track: this.withContext(entry.track, userId), startedAt: entry.startedAt, source: entry.source };
    }

    /** 이 곡이 지금 재생 중인지 확인합니다. */
    isNowPlaying(id: string): boolean {
        return this.nowPlaying?.track.id === id;
    }

    /** GET /catalog: 카탈로그의 순서(재생 수가 많은 순)를 그대로 두고 신청 상태와 평가만 붙입니다. */
    getCatalog(userId?: string): TrackWithContext[] {
        return (this.catalog?.tracks ?? []).map(track => this.withContext(track, userId));
    }

    /** GET /state: 재생 중인 곡과 대기열 전체입니다. userId가 신청한 곡에는 mine이 true입니다. */
    getState(userId?: string): StoreState {
        return {
            serverTime: this.now(),
            catalogHash: this.catalog?.hash ?? EMPTY_CATALOG_HASH,
            nowPlaying: this.nowPlaying && this.toNowPlayingEntry(this.nowPlaying, userId),
            queue: this.queue.map(entry => ({
                queueId: entry.queueId,
                track: this.withContext(entry.track, userId),
                requestedAt: entry.requestedAt,
                mine: userId !== undefined && entry.userId === userId,
            })),
        };
    }

    /**
     * GET /search: 전체 곡에서 검색합니다. 블랙리스트에 걸린 곡에는 blacklisted, 그 밖에 카탈로그 밖의 곡에는 out-of-catalog 상태가 붙습니다.
     * 검색어와 limit, offset은 라우터에서 검증된 값이어야 합니다.
     */
    search(query: string, limit: number, offset: number, userId?: string): { total: number; tracks: TrackWithContext[] } {
        const { total, tracks } = this.library.searchTracks(query, limit, offset);
        return { total, tracks: tracks.map(track => this.withContext(track, userId)) };
    }

    /**
     * GET /artists/:id: 아티스트 정보와 참여한 곡(피처링 포함)을 재생 수가 많은 순으로 돌려줍니다. 곡에는 신청 상태와 평가가 붙습니다.
     * limit과 offset은 라우터에서 검증된 값이어야 합니다. 라이브러리에 없는 아티스트이면 404 오류를 던집니다.
     */
    getArtist(id: string, limit: number, offset: number, userId?: string): Artist & { totalTracks: number; tracks: TrackWithContext[] } {
        const artist = this.library.getArtist(id);
        if (!artist) throw new ApiError(404, 'ARTIST_NOT_FOUND', '등록되지 않은 아티스트입니다.');
        const { total, tracks } = this.library.getArtistTracks(id, limit, offset);
        return { ...artist, totalTracks: total, tracks: tracks.map(track => this.withContext(track, userId)) };
    }

    /**
     * GET /albums/:id: 앨범 정보와 라이브러리에 있는 수록곡을 재생 수가 많은 순으로 돌려줍니다. 곡에는 신청 상태와 평가가 붙습니다.
     * limit과 offset은 라우터에서 검증된 값이어야 합니다. 라이브러리에 없는 앨범이면 404 오류를 던집니다.
     */
    getAlbum(id: string, limit: number, offset: number, userId?: string): Album & { totalTracks: number; tracks: TrackWithContext[] } {
        const album = this.library.getAlbum(id);
        if (!album) throw new ApiError(404, 'ALBUM_NOT_FOUND', '등록되지 않은 앨범입니다.');
        const { total, tracks } = this.library.getAlbumTracks(id, limit, offset);
        return { ...album, totalTracks: total, tracks: tracks.map(track => this.withContext(track, userId)) };
    }

    /** 이 사용자가 신청한 곡이 대기열에 있는지 확인합니다. 재생 중인 곡은 대기 중으로 보지 않습니다. */
    private hasPendingRequest(userId: string): boolean {
        return this.queue.some(entry => entry.userId === userId);
    }

    /** GET /me: 이 사용자가 지금 곡을 신청할 수 있는지 알려줍니다. 로그인하지 않았으면 userId가 없습니다. */
    getMe(userId?: string): { canRequest: boolean; reason: 'LOGIN_REQUIRED' | 'MY_REQUEST_PENDING' | null } {
        if (userId === undefined) return { canRequest: false, reason: 'LOGIN_REQUIRED' };
        return this.hasPendingRequest(userId)
            ? { canRequest: false, reason: 'MY_REQUEST_PENDING' }
            : { canRequest: true, reason: null };
    }

    /**
     * POST /queue: 곡을 대기열에 신청합니다.
     * 명세의 순서대로 검사하고, 모두 통과했을 때만 마지막에 대기열을 바꿉니다.
     * 검사와 변경 사이에 await가 없으므로 다른 요청이 끼어들 수 없습니다.
     */
    enqueue(userId: string, id: string): QueueEntry {
        // ---- 검사 ----
        const track = this.library.getTrack(id);
        if (!track) throw new ApiError(404, 'TRACK_NOT_FOUND', '등록되지 않은 곡입니다.');
        if (this.catalog?.isBlacklisted(track)) {
            throw new ApiError(403, 'BLACKLISTED', '이 매장에서 제외한 곡입니다.');
        }
        if (!this.catalog?.has(id)) {
            throw new ApiError(403, 'OUT_OF_CATALOG', '현재 카탈로그에 없는 곡입니다.');
        }
        const status = this.statusOf(track);
        if (status === 'now-playing' || status === 'already-queued') {
            throw new ApiError(409, 'TRACK_ALREADY_QUEUED', '이미 대기열에 있거나 재생 중인 곡입니다.');
        }
        if (status === 'recently-played') {
            const availableAt = this.playedAt.get(id)! + this.trackCooldownMs;
            const retryAfterSec = Math.max(1, Math.ceil((availableAt - this.now()) / 1000));
            throw new ApiError(429, 'TRACK_COOLDOWN', '최근에 재생된 곡입니다.', retryAfterSec);
        }
        if (this.hasPendingRequest(userId)) {
            throw new ApiError(409, 'MY_REQUEST_PENDING', '이미 대기열에 신청한 곡이 있습니다.');
        }

        // ---- 변경 ----
        const entry: QueueEntryServer = {
            queueId: `q${this.nextQueueNumber++}`,
            track,
            requestedAt: this.now(),
            userId,
        };
        this.queue.push(entry);
        return {
            queueId: entry.queueId,
            track: this.withContext(track, userId),
            requestedAt: entry.requestedAt,
            mine: true,
        };
    }

    /**
     * PUT /admin/now-playing: 관리자가 재생하려는 곡을 보고받아 재생 상태를 기록합니다.
     * 명세의 순서대로 검사하고, 모두 통과했을 때만 마지막에 상태를 바꿉니다.
     */
    reportNowPlaying(id: string): NowPlayingEntry {
        // ---- 검사 ----
        const track = this.library.getTrack(id);
        if (!track) throw new ApiError(404, 'TRACK_NOT_FOUND', '등록되지 않은 곡입니다.');

        let source: PlaySource;
        let takeFromQueue = false;
        if (this.nowPlaying?.track.id === id) {
            // 같은 곡을 다시 재생하는 경우입니다. 대기열과 source는 그대로 둡니다.
            source = this.nowPlaying.source;
        } else if (this.queue.length > 0) {
            if (this.queue[0].track.id !== id) {
                throw new ApiError(409, 'NOT_NEXT_IN_QUEUE', '대기열의 맨 앞 곡이 아닙니다.');
            }
            source = 'request';
            takeFromQueue = true;
        } else {
            if (this.catalog?.isBlacklisted(track)) {
                throw new ApiError(403, 'BLACKLISTED', '이 매장에서 제외한 곡입니다.');
            }
            if (!this.catalog?.has(id)) {
                throw new ApiError(403, 'OUT_OF_CATALOG', '현재 카탈로그에 없는 곡입니다.');
            }
            source = 'fallback';
        }

        // ---- 변경 ----
        if (takeFromQueue) this.queue.shift();
        const startedAt = this.now();
        this.playedAt.set(id, startedAt);
        this.nowPlaying = { track, startedAt, source };
        return this.toNowPlayingEntry(this.nowPlaying);
    }

    /**
     * GET /admin/fallback-track: 대기열이 비었을 때 자동으로 재생할 곡을 고릅니다. 상태는 바꾸지 않습니다.
     * 지금 신청할 수 있는 곡 중에서 무작위로 고르고, 없으면 카탈로그에서 가장 오래전에 재생된 곡을 돌려줍니다.
     */
    getFallbackTrack(): TrackWithContext {
        const tracks = this.catalog?.tracks ?? [];
        const available = tracks.filter(track => this.statusOf(track) === 'available');
        if (available.length > 0) return this.withContext(available[Math.floor(this.random() * available.length)]);

        let oldest: Track | undefined;
        for (const track of tracks) {
            const startedAt = this.playedAt.get(track.id);
            if (startedAt === undefined) continue;
            if (oldest === undefined || startedAt < this.playedAt.get(oldest.id)!) oldest = track;
        }
        if (!oldest) throw new ApiError(409, 'NO_TRACKS', '재생할 수 있는 곡이 없습니다.');
        return this.withContext(oldest);
    }
}
