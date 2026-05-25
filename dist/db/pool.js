import pg from "pg";
import { env } from "../config.js";
export const pool = new pg.Pool({
    connectionString: env.DATABASE_URL,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
});
export async function withClient(fn) {
    const client = await pool.connect();
    try {
        return await fn(client);
    }
    finally {
        client.release();
    }
}
export async function withTenantClient(tenantId, fn) {
    return withClient(async (client) => {
        if (env.DB_USE_RLS) {
            await client.query("select set_config('app.tenant_id', $1, true)", [
                tenantId,
            ]);
        }
        return fn(client);
    });
}
