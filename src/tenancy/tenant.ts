import type { FastifyRequest } from "fastify";
import { withClient } from "../db/pool.js";

const uuidRegex =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const cache = new Map<string, { tenantId: string; expiresAt: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

export async function tenantContextHook(req: FastifyRequest) {
  const raw = req.headers["x-tenant-id"];
  if (typeof raw !== "string" || raw.length === 0) return;

  if (uuidRegex.test(raw)) {
    req.tenantId = raw;
    return;
  }

  const cached = cache.get(raw);
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    req.tenantId = cached.tenantId;
    return;
  }

  const tenantId = await withClient(async (client) => {
    const res = await client.query<{ id: string }>(
      "select id from tenants where code = $1",
      [raw],
    );
    return res.rows[0]?.id ?? null;
  });

  if (tenantId) {
    cache.set(raw, { tenantId, expiresAt: now + CACHE_TTL_MS });
    req.tenantId = tenantId;
  }
}
