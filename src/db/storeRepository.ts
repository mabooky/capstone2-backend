import { pool } from './connectionPool.js';
import { parseCatalogConfig, type CatalogConfig } from '../catalog/catalogConfig.js';

export interface StoreRow {
    id: string;
    name: string;
    /** `scrypt$N$r$p$salt$hash` 형식의 관리자 비밀번호 해시입니다. */
    admin_password_hash: string;
    /** 점주가 마지막으로 저장한 카탈로그 설정입니다. 한 번도 설정하지 않았거나 저장된 값의 형식이 맞지 않으면 null입니다. */
    catalog_config: CatalogConfig | null;
}

/**
 * 등록된 모든 매장을 등록 순서대로 읽습니다. 카탈로그 설정은 형식을 검증해서 돌려주며,
 * 형식이 맞지 않으면 로그를 남기고 null로 돌려줍니다. 이때 DB 값은 바꾸지 않으므로 점주가 다시 설정하면 덮어씁니다.
 */
export async function findAllStores(): Promise<StoreRow[]> {
    const result = await pool.query<Omit<StoreRow, 'catalog_config'> & { catalog_config: unknown }>(
        'SELECT id, name, admin_password_hash, catalog_config FROM stores ORDER BY created_at, id',
    );
    return result.rows.map(row => {
        try {
            const config = row.catalog_config === null ? null : parseCatalogConfig(row.catalog_config);
            return { ...row, catalog_config: config };
        } catch (error) {
            console.error(`매장(${row.id})의 카탈로그 설정 형식이 올바르지 않아 설정하지 않은 상태로 시작합니다.`, error);
            return { ...row, catalog_config: null };
        }
    });
}

/** 매장의 카탈로그 설정을 저장합니다. 매장이 없으면 오류를 던집니다. */
export async function updateStoreCatalogConfig(storeId: string, config: CatalogConfig): Promise<void> {
    // pg는 배열을 PG 배열로 바꾸므로 jsonb에 넣을 값은 직접 JSON 문자열로 바꿉니다.
    const result = await pool.query('UPDATE stores SET catalog_config = $2::jsonb WHERE id = $1', [storeId, JSON.stringify(config)]);
    if (result.rowCount !== 1) {
        throw new Error(`카탈로그 설정을 저장할 매장(${storeId})이 없습니다.`);
    }
}
