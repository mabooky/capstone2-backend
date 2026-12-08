import { findAllTracks } from '../db/trackRepository.js';
import { findAllAlbums } from '../db/albumRepository.js';
import { findAllArtists } from '../db/artistRepository.js';
import { createLibraryFrom, type Library } from './library.js';

/** DB에서 곡, 앨범, 아티스트를 읽어 메모리 라이브러리를 만듭니다. 서버를 시작할 때 한 번 호출합니다. */
export async function loadLibrary(): Promise<Library> {
    const [trackRows, albumRows, artistRows] = await Promise.all([findAllTracks(), findAllAlbums(), findAllArtists()]);
    return createLibraryFrom(trackRows, albumRows, artistRows);
}
