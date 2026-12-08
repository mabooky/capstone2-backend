import { isValidCoordinate, type Track } from './track.js';
import type { Album } from './album.js';
import type { Artist } from './artist.js';
import type { TrackRow } from '../db/trackRepository.js';
import type { AlbumRow } from '../db/albumRepository.js';
import type { ArtistRow } from '../db/artistRepository.js';

/** 서버를 시작할 때 한 번 읽어 메모리에 올려 두는 읽기 전용 음악 데이터(곡, 앨범, 아티스트)와 그 검색입니다. 모든 매장이 하나를 공유합니다. */
export interface Library {
    /** 전체 곡입니다. ID순으로 정렬되어 있습니다. */
    readonly tracks: readonly Track[];
    /** 전체 앨범입니다. ID순으로 정렬되어 있습니다. */
    readonly albums: readonly Album[];
    /** 전체 아티스트입니다. ID순으로 정렬되어 있습니다. */
    readonly artists: readonly Artist[];
    getTrack(id: string): Track | undefined;
    getAlbum(id: string): Album | undefined;
    getArtist(id: string): Artist | undefined;
    /**
     * 제목과 아티스트에서 검색어를 찾습니다. 일치 정도에 따라 아래 단계 순으로 돌려주며, 같은 단계에서는 재생 수가 많은 순, 같으면 곡 ID순입니다.
     * 1. 제목이 검색어와 같음 2. 참여 아티스트 중 한 명의 이름이 검색어와 같음 3. 제목이 검색어로 시작
     * 4. 참여 아티스트 중 한 명의 이름이 검색어로 시작 5. 제목에 검색어가 들어 있음 6. 아티스트에 검색어가 들어 있음
     * 비교할 때는 대소문자, 전각과 반각(NFKC), 연속된 공백의 차이를 무시합니다.
     */
    searchTracks(query: string, limit: number, offset: number): { total: number; tracks: Track[] };
    /**
     * 이름에서 검색어를 찾습니다. 정확히 일치, 검색어로 시작, 검색어가 들어 있음 순으로 돌려주며,
     * 같은 단계에서는 월간 청취자 수가 많은 순(값이 없으면 뒤), 같으면 아티스트 ID순입니다. 정규화는 searchTracks와 같습니다.
     */
    searchArtists(query: string, limit: number, offset: number): { total: number; artists: Artist[] };
    /**
     * 앨범 이름과 앨범 아티스트에서 검색어를 찾습니다. 단계는 searchTracks의 제목 자리에 앨범 이름을 넣은 것과 같고,
     * 같은 단계에서는 라이브러리에 있는 수록곡 중 가장 많이 재생된 곡의 재생 수가 많은 순, 같으면 앨범 ID순입니다. 정규화는 searchTracks와 같습니다.
     */
    searchAlbums(query: string, limit: number, offset: number): { total: number; albums: Album[] };
    /**
     * 아티스트가 참여한 곡(피처링 포함) 중 offset부터 limit개를 재생 수가 많은 순, 같으면 곡 ID순으로 돌려줍니다.
     * total은 참여한 곡 전체의 수입니다. 라이브러리에 없는 아티스트이면 total이 0입니다.
     */
    getArtistTracks(id: string, limit: number, offset: number): { total: number; tracks: Track[] };
    /**
     * 라이브러리에 있는 앨범 수록곡 중 offset부터 limit개를 재생 수가 많은 순, 같으면 곡 ID순으로 돌려줍니다.
     * total은 라이브러리에 있는 수록곡 전체의 수입니다. 라이브러리에 없는 앨범이면 total이 0입니다.
     */
    getAlbumTracks(id: string, limit: number, offset: number): { total: number; tracks: Track[] };
}

/** ID순으로 정렬하기 위한 비교 함수입니다. */
function byId(a: { id: string }, b: { id: string }): number {
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** tracks_v5의 행을 곡으로 바꾸고 ID순으로 정렬합니다. 좌표가 [-1, 1] 범위의 유한한 숫자가 아니거나 ID가 겹치는 행이 있으면 오류를 던집니다. */
function toTracks(rows: readonly TrackRow[]): Track[] {
    const tracks: Track[] = rows
        .map(row => ({
            id: row.id,
            title: row.title,
            artist: row.artist,
            artistIds: row.artist_ids,
            duration: row.duration_ms,
            playCount: Number(row.play_count),
            albumId: row.album_id,
            albumThumbUrl: row.album_thumb_url,
            previewUrl: row.preview_url,
            valence: row.valence,
            arousal: row.arousal,
        }))
        // DB가 돌려주는 행 순서는 보장되지 않으므로 ID로 정렬합니다.
        .sort(byId);

    const ids = new Set<string>();
    for (const track of tracks) {
        if (!isValidCoordinate(track.valence) || !isValidCoordinate(track.arousal)) {
            throw new Error(`곡(${track.id})의 감정 좌표가 올바르지 않습니다.`);
        }
        if (ids.has(track.id)) {
            throw new Error(`곡 ID(${track.id})가 중복되었습니다.`);
        }
        ids.add(track.id);
    }
    return tracks;
}

function toAlbum(row: AlbumRow): Album {
    return {
        id: row.id,
        name: row.name,
        type: row.type,
        artist: row.artist,
        artistIds: row.artist_ids,
        releaseDate: row.release_date,
        coverUrl640: row.cover_url_640,
        coverUrl300: row.cover_url_300,
        coverUrl64: row.cover_url_64,
    };
}

function toArtist(row: ArtistRow): Artist {
    return {
        id: row.id,
        name: row.name,
        imageUrl640: row.image_url_640,
        imageUrl320: row.image_url_320,
        imageUrl160: row.image_url_160,
        monthlyListeners: row.monthly_listeners === null ? null : Number(row.monthly_listeners),
    };
}

/** 검색에서 비교할 수 있도록 문자열을 정규화합니다. NFKC로 바꾸고 소문자로 만든 뒤, 연속된 공백을 하나로 줄이고 앞뒤 공백을 지웁니다. */
function normalize(text: string): string {
    return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** 검색에 쓰려고 곡, 앨범, 아티스트마다 미리 정규화해 둔 문자열입니다. */
type SearchKey = {
    /** 곡의 제목, 앨범의 이름, 아티스트의 이름입니다. */
    name: string;
    /** 곡의 참여 아티스트, 앨범의 앨범 아티스트 각각의 이름입니다. 아티스트 라이브러리에 없는 아티스트는 빠지며, 아티스트 자신은 빈 배열입니다. */
    artistNames: string[];
    /** 아티스트 이름을 ', '로 이은 표시용 문자열입니다. 아티스트 자신은 빈 문자열입니다. */
    artist: string;
};

/**
 * 검색어와 얼마나 일치하는지 단계(1~6)로 돌려줍니다. 작을수록 더 잘 일치하며, 일치하지 않으면 undefined입니다.
 * 1. 이름이 같음 2. 아티스트 중 한 명의 이름이 같음 3. 이름이 검색어로 시작 4. 아티스트 중 한 명의 이름이 검색어로 시작 5. 이름에 들어 있음 6. 아티스트에 들어 있음
 */
function matchTier(key: SearchKey, needle: string): number | undefined {
    if (key.name === needle) return 1;
    if (key.artistNames.some(name => name === needle)) return 2;
    if (key.name.startsWith(needle)) return 3;
    if (key.artistNames.some(name => name.startsWith(needle))) return 4;
    if (key.name.includes(needle)) return 5;
    if (key.artist.includes(needle)) return 6;
    return undefined;
}

/**
 * items에서 검색어와 일치하는 것을 단계 순, 같은 단계에서는 popularity가 큰 순으로 정렬해 offset부터 limit개를 돌려줍니다.
 * items는 ID순이어야 하며, sort는 안정 정렬이므로 단계와 popularity가 같으면 ID순으로 남습니다.
 */
function rankedSearch<T>(
    items: readonly T[],
    keys: readonly SearchKey[],
    popularity: (item: T) => number,
    query: string,
    limit: number,
    offset: number,
): { total: number; items: T[] } {
    const needle = normalize(query);
    if (needle === '') return { total: 0, items: [] };
    const matches: { item: T; tier: number; popularity: number }[] = [];
    for (let i = 0; i < items.length; i++) {
        const tier = matchTier(keys[i], needle);
        if (tier !== undefined) matches.push({ item: items[i], tier, popularity: popularity(items[i]) });
    }
    matches.sort((a, b) => a.tier - b.tier || b.popularity - a.popularity);
    return { total: matches.length, items: matches.slice(offset, offset + limit).map(match => match.item) };
}

/**
 * tracks_v5, albums_v5, artists_v5의 행으로 메모리 라이브러리를 만듭니다. DB에는 접속하지 않습니다.
 * 곡의 좌표가 올바르지 않거나 곡 ID가 겹치면 오류를 던집니다. tracks_v5의 제약상 생길 수 없는 경우이므로, 생겼다면 곡 데이터를 잘못 올린 것입니다.
 */
export function createLibraryFrom(
    trackRows: readonly TrackRow[],
    albumRows: readonly AlbumRow[],
    artistRows: readonly ArtistRow[],
): Library {
    const tracks = toTracks(trackRows);
    const trackById = new Map(tracks.map(track => [track.id, track]));
    const albums = albumRows.map(toAlbum).sort(byId);
    const artists = artistRows.map(toArtist).sort(byId);
    const albumById = new Map(albums.map(album => [album.id, album]));
    const artistById = new Map(artists.map(artist => [artist.id, artist]));

    /** 아티스트 ID들을 정규화한 이름으로 바꿉니다. 라이브러리에 없는 아티스트는 뺍니다. */
    const artistNamesOf = (ids: readonly string[]): string[] =>
        ids.flatMap(id => {
            const artist = artistById.get(id);
            return artist === undefined ? [] : [normalize(artist.name)];
        });
    const trackKeys: SearchKey[] = tracks.map(track => ({
        name: normalize(track.title),
        artistNames: artistNamesOf(track.artistIds),
        artist: normalize(track.artist),
    }));
    const albumKeys: SearchKey[] = albums.map(album => ({
        name: normalize(album.name),
        artistNames: artistNamesOf(album.artistIds),
        artist: normalize(album.artist),
    }));
    const artistKeys: SearchKey[] = artists.map(artist => ({ name: normalize(artist.name), artistNames: [], artist: '' }));

    // 아티스트별 참여 곡과 앨범별 수록곡입니다. tracks가 ID순이고 sort는 안정 정렬이므로, 재생 수가 같으면 ID순으로 남습니다.
    const tracksByArtist = new Map<string, Track[]>();
    const tracksByAlbum = new Map<string, Track[]>();
    const addTo = (map: Map<string, Track[]>, key: string, track: Track): void => {
        const list = map.get(key);
        if (list === undefined) map.set(key, [track]);
        else list.push(track);
    };
    for (const track of tracks) {
        for (const artistId of new Set(track.artistIds)) addTo(tracksByArtist, artistId, track);
        addTo(tracksByAlbum, track.albumId, track);
    }
    for (const list of [...tracksByArtist.values(), ...tracksByAlbum.values()]) list.sort((a, b) => b.playCount - a.playCount);

    // 앨범의 인기도는 라이브러리에 있는 수록곡 중 가장 많이 재생된 곡의 재생 수입니다. 수록곡이 없으면 0입니다.
    const albumPopularity = new Map<string, number>();
    for (const track of tracks) {
        albumPopularity.set(track.albumId, Math.max(albumPopularity.get(track.albumId) ?? 0, track.playCount));
    }

    return {
        tracks,
        albums,
        artists,

        getTrack(id: string): Track | undefined {
            return trackById.get(id);
        },

        getAlbum(id: string): Album | undefined {
            return albumById.get(id);
        },

        getArtist(id: string): Artist | undefined {
            return artistById.get(id);
        },

        searchTracks(query: string, limit: number, offset: number): { total: number; tracks: Track[] } {
            const { total, items } = rankedSearch(tracks, trackKeys, track => track.playCount, query, limit, offset);
            return { total, tracks: items };
        },

        searchArtists(query: string, limit: number, offset: number): { total: number; artists: Artist[] } {
            // 월간 청취자 수가 없는 아티스트는 0명인 아티스트보다도 뒤에 둡니다.
            const { total, items } = rankedSearch(artists, artistKeys, artist => artist.monthlyListeners ?? -1, query, limit, offset);
            return { total, artists: items };
        },

        searchAlbums(query: string, limit: number, offset: number): { total: number; albums: Album[] } {
            const { total, items } = rankedSearch(albums, albumKeys, album => albumPopularity.get(album.id) ?? 0, query, limit, offset);
            return { total, albums: items };
        },

        getArtistTracks(id: string, limit: number, offset: number): { total: number; tracks: Track[] } {
            const list = tracksByArtist.get(id) ?? [];
            return { total: list.length, tracks: list.slice(offset, offset + limit) };
        },

        getAlbumTracks(id: string, limit: number, offset: number): { total: number; tracks: Track[] } {
            const list = tracksByAlbum.get(id) ?? [];
            return { total: list.length, tracks: list.slice(offset, offset + limit) };
        },
    };
}
