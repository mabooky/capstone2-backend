/** 곡 그 자체입니다. Library가 이 형태로 돌려줍니다. tracks_v5의 한 행에 해당합니다. */
export type Track = {
    id: string; // Spotify 곡 ID
    title: string;
    artist: string; // 참여 아티스트 이름을 ', '로 이은 표시용 문자열
    artistIds: string[]; // Spotify 아티스트 ID. artist와 같은 순서
    duration: number; // ms
    playCount: number; // Spotify 누적 재생 수. 값이 없는 곡은 0
    albumId: string; // Spotify 앨범 ID
    albumThumbUrl: string | null; // 64픽셀 앨범 커버. 없으면 null
    previewUrl: string; // 30초 미리듣기 MP3
    valence: number; // [-1, 1]
    arousal: number; // [-1, 1]
}

/** 값이 [-1, 1] 범위의 유한한 숫자인지 확인합니다. */
export function isValidCoordinate(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= -1 && value <= 1;
}
