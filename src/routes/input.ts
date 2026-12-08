import { ApiError } from '../errors.js';

/** 요청 입력의 형식을 변환하고 확인하는 도구입니다. 검색 쿼리처럼 여러 API가 함께 쓰는 입력은 범위까지 확인하며, 그 밖의 의미 검사는 Store가 합니다. */

function invalid(message: string): ApiError {
    return new ApiError(400, 'INVALID_INPUT', message);
}

/** 쿼리 문자열을 숫자로 바꿉니다. 없으면 undefined이고, 숫자가 아니면 NaN입니다. */
export function queryNumber(value: unknown): number | undefined {
    if (value === undefined) return undefined;
    return typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
}

/** 필수 쿼리 문자열을 읽습니다. */
export function queryString(value: unknown, name: string): string {
    if (typeof value !== 'string') throw invalid(`${name} 쿼리 파라미터가 필요합니다.`);
    return value;
}

/** 목록을 나누어 받는 API의 쿼리 파라미터(limit, offset)를 읽고 검증합니다. limit은 기본 20, 최대 50이고 offset은 기본 0입니다. */
export function pageQuery(query: Record<string, unknown>): { limit: number; offset: number } {
    const limit = queryNumber(query.limit) ?? 20;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw invalid('limit은 1 이상 50 이하의 정수여야 합니다.');
    const offset = queryNumber(query.offset) ?? 0;
    if (!Number.isInteger(offset) || offset < 0) throw invalid('offset은 0 이상의 정수여야 합니다.');
    return { limit, offset };
}

/** 검색 API의 쿼리 파라미터(q, limit, offset)를 읽고 검증합니다. limit과 offset의 규칙은 pageQuery와 같습니다. */
export function searchQuery(query: Record<string, unknown>): { q: string; limit: number; offset: number } {
    const q = queryString(query.q, 'q');
    if (q.trim() === '') throw invalid('q는 비어 있을 수 없습니다.');
    return { q, ...pageQuery(query) };
}

/** 요청 본문에서 필수 문자열 항목을 읽습니다. */
export function bodyString(body: unknown, key: string): string {
    const value = (body as Record<string, unknown> | undefined)?.[key];
    if (typeof value !== 'string' || value.trim() === '') throw invalid(`${key}의 형식이 올바르지 않습니다.`);
    return value;
}

/** 요청 본문에서 곡 평가 값을 읽습니다. 추천은 1, 비추천은 -1이며, 그 밖의 값(취소를 뜻하는 0 포함)은 오류입니다. */
export function bodyRating(body: unknown, key: string): 1 | -1 {
    const value = (body as Record<string, unknown> | undefined)?.[key];
    if (value !== 1 && value !== -1) throw invalid(`${key}는 1 또는 -1이어야 합니다.`);
    return value;
}

/** 요청 본문에서 숫자 항목을 읽습니다. 없으면 undefined이고, 숫자가 아니면 오류입니다. */
export function bodyNumber(body: unknown, key: string): number | undefined {
    const value = (body as Record<string, unknown> | undefined)?.[key];
    if (value === undefined) return undefined;
    if (typeof value !== 'number') throw invalid(`${key}의 형식이 올바르지 않습니다.`);
    return value;
}
