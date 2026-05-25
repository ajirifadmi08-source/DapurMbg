import { z } from "zod";
import { withClient } from "../db/pool.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
const LoginBody = z.object({
    email: z.string().email(),
    password: z.string().min(8),
});
function isDbAuthError(err) {
    const code = err && typeof err === "object" ? String(err.code || "") : "";
    const msg = err && typeof err === "object" ? String(err.message || "") : String(err || "");
    return code === "28P01" || /password authentication failed/i.test(msg);
}
const DevBootstrapBody = z
    .object({
    tenantCode: z.string().min(1).max(64).optional(),
    tenantName: z.string().min(1).max(200).optional(),
    tenantRegion: z.string().max(32).optional(),
    adminEmail: z.string().email().optional(),
    adminPassword: z.string().min(8).optional(),
})
    .default({});
export async function authRoutes(app) {
    app.post("/dev-bootstrap", { config: { public: true } }, async (req) => {
        if (process.env.NODE_ENV === "production") {
            throw app.httpErrors.forbidden("dev bootstrap disabled in production");
        }
        const body = DevBootstrapBody.parse(req.body);
        const tenantCode = (body.tenantCode ?? "demo").trim();
        const tenantName = (body.tenantName ?? "Demo Dapur MBG").trim();
        const tenantRegion = body.tenantRegion ?? null;
        const email = (body.adminEmail ?? "admin@demo.local").toLowerCase();
        const adminPassword = body.adminPassword ?? "admin12345";
        const passwordHash = hashPassword(adminPassword);
        let result;
        try {
            result = await withClient(async (client) => {
                await client.query("begin");
                try {
                    const tenantRes = await client.query(`
              insert into tenants (code, name, region_code)
              values ($1,$2,$3)
              on conflict (code)
              do update set name = excluded.name, region_code = excluded.region_code
              returning id
              `, [tenantCode, tenantName, tenantRegion]);
                    const tenantId = tenantRes.rows[0].id;
                    const userRes = await client.query(`
              insert into users (email, password_hash)
              values ($1,$2)
              on conflict (email)
              do update set password_hash = excluded.password_hash, is_active = true
              returning id
              `, [email, passwordHash]);
                    const userId = userRes.rows[0].id;
                    await client.query(`
              insert into user_tenants (tenant_id, user_id, role)
              values ($1,$2,$3)
              on conflict do nothing
              `, [tenantId, userId, "admin_tenant"]);
                    try {
                        const defaults = [
                            { key: "cash", code: "1100", name: "Kas/Bank", type: "asset" },
                            { key: "ar", code: "1200", name: "Piutang Usaha", type: "asset" },
                            {
                                key: "tax_receivable",
                                code: "1300",
                                name: "Pajak Masukan",
                                type: "asset",
                            },
                            {
                                key: "ap",
                                code: "2100",
                                name: "Hutang Usaha",
                                type: "liability",
                            },
                            {
                                key: "tax_payable",
                                code: "2200",
                                name: "Hutang Pajak",
                                type: "liability",
                            },
                            {
                                key: "revenue",
                                code: "4100",
                                name: "Pendapatan",
                                type: "revenue",
                            },
                            {
                                key: "cogs",
                                code: "5101",
                                name: "Harga Pokok Penjualan (HPP)",
                                type: "expense",
                            },
                            {
                                key: "expense",
                                code: "5100",
                                name: "Beban Operasional",
                                type: "expense",
                            },
                        ];
                        for (const d of defaults) {
                            const accRes = await client.query(`
                  insert into chart_accounts (tenant_id, code, name, type)
                  values ($1,$2,$3,$4)
                  on conflict (tenant_id, code)
                  do update set name = excluded.name, type = excluded.type, is_active = true
                  returning id
                  `, [tenantId, d.code, d.name, d.type]);
                            const accountId = accRes.rows[0].id;
                            await client.query(`
                  insert into account_defaults (tenant_id, key, account_id)
                  values ($1,$2,$3)
                  on conflict (tenant_id, key)
                  do update set account_id = excluded.account_id
                  `, [tenantId, d.key, accountId]);
                        }
                    }
                    catch (err) {
                        if (err?.code !== "42P01")
                            throw err;
                    }
                    try {
                        const warehouses = [
                            { code: "UNASSIGNED", name: "Unassigned", isSystem: true },
                            { code: "MAIN", name: "Gudang Utama", isSystem: false },
                        ];
                        for (const w of warehouses) {
                            await client.query(`
                insert into warehouses (tenant_id, code, name, is_system)
                values ($1,$2,$3,$4)
                on conflict (tenant_id, code)
                do update set name = excluded.name, is_system = excluded.is_system, is_active = true, updated_at = now()
                `, [tenantId, w.code, w.name, w.isSystem]);
                        }
                    }
                    catch (err) {
                        if (err?.code !== "42P01")
                            throw err;
                    }
                    try {
                        await client.query(`
              insert into pos_outlets (tenant_id, code, name, address, phone)
              values ($1,$2,$3,$4,$5)
              on conflict (tenant_id, code)
              do update set
                name = excluded.name,
                address = excluded.address,
                phone = excluded.phone,
                is_active = true,
                updated_at = now()
              `, [tenantId, "MAIN", "Outlet Utama", "Alamat Outlet", "08123456789"]);
                    }
                    catch (err) {
                        if (err?.code !== "42P01")
                            throw err;
                    }
                    await client.query("commit");
                    return { tenantId, userId, roles: ["admin_tenant"] };
                }
                catch (err) {
                    await client.query("rollback");
                    throw err;
                }
            });
        }
        catch (err) {
            if (isDbAuthError(err)) {
                throw app.httpErrors.serviceUnavailable("database authentication failed (28P01). Periksa DATABASE_URL / password Postgres.");
            }
            throw err;
        }
        const token = await app.jwt.sign({
            userId: result.userId,
            tenantId: result.tenantId,
            roles: result.roles,
        });
        return { token, tenant: tenantCode, email };
    });
    app.post("/login", { config: { public: true } }, async (req) => {
        const tenantId = req.tenantId;
        if (!tenantId)
            throw app.httpErrors.badRequest("missing x-tenant-id");
        const body = LoginBody.parse(req.body);
        let row;
        try {
            row = await withClient(async (client) => {
                const res = await client.query(`
            select
              u.id as user_id,
              u.password_hash as password_hash,
              array_agg(ut.role order by ut.role) as roles
            from users u
            join user_tenants ut on ut.user_id = u.id
            where u.email = $1 and ut.tenant_id = $2
            group by u.id, u.password_hash
            `, [body.email.toLowerCase(), tenantId]);
                return res.rows[0] ?? null;
            });
        }
        catch (err) {
            if (isDbAuthError(err)) {
                throw app.httpErrors.serviceUnavailable("database authentication failed (28P01). Periksa DATABASE_URL / password Postgres.");
            }
            throw err;
        }
        if (!row)
            throw app.httpErrors.unauthorized("invalid credentials");
        if (!verifyPassword(body.password, row.password_hash)) {
            throw app.httpErrors.unauthorized("invalid credentials");
        }
        const token = await app.jwt.sign({
            userId: row.user_id,
            tenantId,
            roles: row.roles ?? [],
        });
        return { token };
    });
    app.get("/me", async (req) => {
        if (!req.user)
            throw app.httpErrors.unauthorized();
        return req.user;
    });
}
