import { murmur3 } from '../murmur3.js';
import { CatalogConfigError, type Blacklist, type CatalogConfig } from './catalogConfig.js';
import type { Track } from '../library/track.js';
import type { Library } from '../library/library.js';

/** 설정으로 만든 카탈로그입니다. 만든 뒤에는 바뀌지 않습니다. */
export type Catalog = {
    readonly config: CatalogConfig;
    readonly tracks: readonly Track[];
    readonly status: 'complete' | 'insufficient-candidates' | 'empty';
    /** 기준곡을 포함한 영역 안의 고유 후보 곡 수이며, 블랙리스트에 걸린 곡은 세지 않습니다. */
    readonly candidateCount: number;
    /** 곡 목록(순서 포함)에서 계산한 8자리 16진수 해시입니다. 목록이 같으면 같은 값입니다. */
    readonly hash: string;
    /** 곡이 카탈로그에 있는지 빠르게 확인합니다. 빠른 조회를 위해 내부적으로 Set을 활용합니다. */
    has(trackId: string): boolean;
    /** 곡 자신이나 참여 아티스트 중 한 명이라도 블랙리스트에 있는지 확인합니다. */
    isBlacklisted(track: Track): boolean;
};

type Point = { valence: number; arousal: number };

/** 기준곡 방식에서 볼록 껍질 바깥으로 넓히는 원형 버퍼의 반지름입니다. */
const BUFFER = 0.1;

/** 경계를 계산할 때 허용하는 부동소수점 오차입니다. 정규화한 좌표 기준의 절댓값입니다. */
const EPS = 1e-12;

function cross(a: Point, b: Point, c: Point): number {
    return (b.valence - a.valence) * (c.arousal - a.arousal) - (b.arousal - a.arousal) * (c.valence - a.valence);
}

/** 모노톤 체인으로 볼록 껍질을 구합니다. 한 직선 위의 점들은 양 끝점으로, 모두 같은 점은 한 점으로 줄어듭니다. */
function hull(points: Point[]): Point[] {
    const unique = [...new Map(points.map(p => [`${p.valence},${p.arousal}`, p])).values()]
        .sort((a, b) => a.valence - b.valence || a.arousal - b.arousal);
    if (unique.length <= 1) return unique;

    const lower: Point[] = [];
    for (const p of unique) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
        lower.push(p);
    }

    const upper: Point[] = [];
    for (const p of [...unique].reverse()) {
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
        upper.push(p);
    }

    return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** 점 p와 선분 ab 사이의 최단 거리입니다. a와 b가 같으면 두 점 사이의 거리입니다. */
function segmentDistance(p: Point, a: Point, b: Point): number {
    const dx = b.valence - a.valence;
    const dy = b.arousal - a.arousal;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0
        ? 0
        : Math.max(0, Math.min(1, ((p.valence - a.valence) * dx + (p.arousal - a.arousal) * dy) / lengthSquared));
    return Math.hypot(p.valence - a.valence - t * dx, p.arousal - a.arousal - t * dy);
}

/** 점 p가 볼록 껍질 안에 있거나, 껍질의 변에서 BUFFER 거리 안에 있는지 확인합니다. */
function inBufferedHull(p: Point, polygon: Point[]): boolean {
    if (polygon.length >= 3 && polygon.every((a, i) => cross(a, polygon[(i + 1) % polygon.length], p) >= 0)) return true;
    return polygon.some((a, i) => segmentDistance(p, a, polygon[(i + 1) % polygon.length]) <= BUFFER + EPS);
}

/** 곡의 ID를 순서대로 쉼표로 이어 해시합니다. Spotify ID에는 쉼표가 없어서 서로 다른 목록이 같은 문자열이 될 수 없습니다. */
function hashCatalog(tracks: readonly Track[]): string {
    return murmur3(tracks.map(track => track.id).join(',')).toString(16).padStart(8, '0');
}

/** 카탈로그를 설정하지 않은 매장의 해시입니다. 빈 곡 목록의 해시입니다. */
export const EMPTY_CATALOG_HASH = hashCatalog([]);

/** 곡 자신의 ID가 있거나 참여 아티스트 중 한 명이라도 블랙리스트에 있으면 true를 돌려주는 판정 함수를 만듭니다. */
function compileBlacklistPredicate(blacklist: Blacklist): (track: Track) => boolean {
    const blacklistedTrackIds = new Set(blacklist.trackIds);
    const blacklistedArtistIds = new Set(blacklist.artistIds);
    return track => blacklistedTrackIds.has(track.id) || track.artistIds.some(id => blacklistedArtistIds.has(id));
}

/** 재생 수가 많은 순으로 정렬합니다. 재생 수가 같으면 곡 ID순입니다. */
function sortByPlayCount(tracks: readonly Track[]): Track[] {
    return [...tracks].sort((a, b) => b.playCount - a.playCount || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** 곡마다 randomSeed와 곡 ID로 점수(32비트 해시)를 매겨 낮은 순으로 정렬합니다. 점수가 같으면 곡 ID순이며, 곡의 입력 순서와 무관합니다. */
function rankByScore(tracks: readonly Track[], randomSeed: number): Track[] {
    return tracks
        .map(track => ({ track, score: murmur3(track.id, randomSeed) }))
        .sort((a, b) => a.score - b.score || (a.track.id < b.track.id ? -1 : a.track.id > b.track.id ? 1 : 0))
        .map(entry => entry.track);
}

/** 블랙리스트의 곡과 아티스트가 모두 라이브러리에 있는지 확인합니다. 없는 것이 있으면 CatalogConfigError를 던집니다. 점주의 요청을 처리할 때 씁니다. */
export function checkBlacklistIds(library: Pick<Library, 'getTrack' | 'getArtist'>, blacklist: Blacklist): void {
    if (blacklist.trackIds.some(id => library.getTrack(id) === undefined)) {
        throw new CatalogConfigError('블랙리스트에 등록되지 않은 곡이 있습니다.');
    }
    if (blacklist.artistIds.some(id => library.getArtist(id) === undefined)) {
        throw new CatalogConfigError('블랙리스트에 등록되지 않은 아티스트가 있습니다.');
    }
}

/**
 * 설정에 따라 곡 라이브러리에서 카탈로그를 만듭니다. DB에는 접근하지 않습니다.
 * config는 parseCatalogConfig로 형식이 검증된 값이어야 합니다. 기준곡이 곡 라이브러리에 없거나 블랙리스트에 걸리면 CatalogConfigError를 던집니다.
 * 블랙리스트의 곡과 아티스트가 라이브러리에 있는지는 확인하지 않으며, 없는 것은 어떤 곡에도 걸리지 않으므로 무시됩니다. 확인이 필요하면 checkBlacklistIds를 먼저 부릅니다.
 * 영역 안의 곡에서 블랙리스트에 걸린 곡을 뺀 것이 후보입니다.
 * 후보를 randomSeed로 정한 점수순으로 정렬해 앞의 곡을 뽑으므로, 같은 입력은 항상 같은 결과입니다. 결과는 재생 수가 많은 순입니다.
 */
export function createCatalog(library: Pick<Library, 'tracks' | 'getTrack'>, config: CatalogConfig): Catalog {
    const isBlacklisted = compileBlacklistPredicate(config.blacklist);

    const seeds: Track[] = config.mode === 'seeds'
        ? config.seedTrackIds.map(id => {
            const track = library.getTrack(id);
            if (!track) throw new CatalogConfigError('등록되지 않은 기준곡이 있습니다.');
            if (isBlacklisted(track)) throw new CatalogConfigError('블랙리스트에 걸린 기준곡이 있습니다.');
            return track;
        })
        : [];

    const polygon = hull(seeds);
    const candidates = library.tracks.filter(p => !isBlacklisted(p) && (config.mode === 'range'
        ? p.valence >= config.valenceMin - EPS && p.valence <= config.valenceMax + EPS &&
          p.arousal >= config.energyMin - EPS && p.arousal <= config.energyMax + EPS
        : inBufferedHull(p, polygon))
    );

    const seedIds = new Set(seeds.map(t => t.id));
    const others = rankByScore(candidates.filter(t => !seedIds.has(t.id)), config.randomSeed).slice(0, config.n - seeds.length);
    const tracks = sortByPlayCount([...seeds, ...others]);

    const trackIds = new Set(tracks.map(track => track.id));
    return {
        config,
        tracks,
        status: tracks.length === 0 ? 'empty' : tracks.length < config.n ? 'insufficient-candidates' : 'complete',
        candidateCount: candidates.length,
        hash: hashCatalog(tracks),
        has: trackId => trackIds.has(trackId),
        isBlacklisted,
    };
}
