import type { Track } from './track.js';
import type { Album } from './album.js';
import type { Artist } from './artist.js';
import type { TrackRow } from '../db/trackRepository.js';
import type { AlbumRow } from '../db/albumRepository.js';
import type { ArtistRow } from '../db/artistRepository.js';
import { isValidCoordinate } from '../models/catalogConfig.js';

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
    /** 제목과 아티스트에서 검색어를 찾습니다. 검색어로 시작하는 곡을 먼저 돌려줍니다. */
    searchTracks(query: string, limit: number, offset: number): { total: number; tracks: Track[] };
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
    const searchTexts = tracks.map(track => `${track.title}\n${track.artist}`.toLowerCase());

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
            const needle = query.trim().toLowerCase();
            if (needle === '') return { total: 0, tracks: [] };
            const startsWithNeedle: Track[] = [];
            const containsNeedle: Track[] = [];
            for (let i = 0; i < tracks.length; i++) {
                if (!searchTexts[i].includes(needle)) continue;
                const track = tracks[i];
                const isPrefix = track.title.toLowerCase().startsWith(needle) || track.artist.toLowerCase().startsWith(needle);
                (isPrefix ? startsWithNeedle : containsNeedle).push(track);
            }
            const matches = startsWithNeedle.concat(containsNeedle);
            return { total: matches.length, tracks: matches.slice(offset, offset + limit) };
        },
    };
}
