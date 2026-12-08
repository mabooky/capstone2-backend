export type ErrorCode =
    | 'INVALID_INPUT'
    | 'UNAUTHORIZED'
    | 'CUSTOMER_UNAUTHORIZED'
    | 'INVALID_CREDENTIALS'
    | 'INVALID_KAKAO_CODE'
    | 'KAKAO_UNAVAILABLE'
    | 'BLACKLISTED'
    | 'OUT_OF_CATALOG'
    | 'STORE_NOT_FOUND'
    | 'TRACK_NOT_FOUND'
    | 'ARTIST_NOT_FOUND'
    | 'ALBUM_NOT_FOUND'
    | 'QUEUE_ITEM_NOT_FOUND'
    | 'TRACK_ALREADY_QUEUED'
    | 'MY_REQUEST_PENDING'
    | 'NOT_NEXT_IN_QUEUE'
    | 'NOT_NOW_PLAYING'
    | 'NO_TRACKS'
    | 'TRACK_COOLDOWN';

/** API 명세의 에러 응답으로 변환되는 오류입니다. 던지면 errorHandler가 응답을 만듭니다. */
export class ApiError extends Error {
    constructor(
        readonly status: number,
        readonly code: ErrorCode,
        message: string,
        readonly retryAfterSec?: number,
    ) {
        super(message);
    }
}
