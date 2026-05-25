import { z } from "zod";
import { withClient } from "./pool.js";
import { hashPassword } from "../auth/password.js";
const SeedEnv = z.object({
    SEED_TENANT_CODE: z.string().min(1).default("demo"),
    SEED_TENANT_NAME: z.string().min(1).default("Demo Dapur MBG"),
    SEED_TENANT_REGION: z.string().optional(),
    SEED_ADMIN_EMAIL: z.string().email().default("admin@demo.local"),
    SEED_ADMIN_PASSWORD: z.string().min(8).default("admin12345"),
});
async function main() {
    const e = SeedEnv.parse(process.env);
    const email = e.SEED_ADMIN_EMAIL.toLowerCase();
    const passwordHash = hashPassword(e.SEED_ADMIN_PASSWORD);
    await withClient(async (client) => {
        await client.query("begin");
        try {
            const tenantRes = await client.query(`
        insert into tenants (code, name, region_code)
        values ($1,$2,$3)
        on conflict (code)
        do update set name = excluded.name, region_code = excluded.region_code
        returning id
        `, [e.SEED_TENANT_CODE, e.SEED_TENANT_NAME, e.SEED_TENANT_REGION ?? null]);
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
                    {
                        key: "cash",
                        code: "1100",
                        name: "Kas/Bank",
                        type: "asset",
                    },
                    {
                        key: "ar",
                        code: "1200",
                        name: "Piutang Usaha",
                        type: "asset",
                    },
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
                    { code: "ELEC", name: "Gudang Elektronik", isSystem: false },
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
          insert into tenant_settings (tenant_id, company_name)
          values ($1,$2)
          on conflict (tenant_id)
          do update set company_name = excluded.company_name, updated_at = now()
          `, [tenantId, e.SEED_TENANT_NAME]);
            }
            catch (err) {
                if (err?.code !== "42P01")
                    throw err;
            }
            try {
                const terms = [
                    { code: "net_0", name: "Net 0", days: 0 },
                    { code: "net_7", name: "Net 7", days: 7 },
                    { code: "net_14", name: "Net 14", days: 14 },
                    { code: "net_30", name: "Net 30", days: 30 },
                ];
                for (const t of terms) {
                    await client.query(`
            insert into payment_terms (tenant_id, code, name, days)
            values ($1,$2,$3,$4)
            on conflict (tenant_id, code)
            do update set name = excluded.name, days = excluded.days, is_active = true, updated_at = now()
            `, [tenantId, t.code, t.name, t.days]);
                }
            }
            catch (err) {
                if (err?.code !== "42P01")
                    throw err;
            }
            try {
                const taxes = [{ code: "ppn_11", name: "PPN 11%", ratePct: 11 }];
                for (const t of taxes) {
                    await client.query(`
            insert into tax_rates (tenant_id, code, name, rate_pct)
            values ($1,$2,$3,$4)
            on conflict (tenant_id, code)
            do update set name = excluded.name, rate_pct = excluded.rate_pct, is_active = true, updated_at = now()
            `, [tenantId, t.code, t.name, t.ratePct]);
                }
            }
            catch (err) {
                if (err?.code !== "42P01")
                    throw err;
            }
            try {
                const tags = [
                    { scope: "all", name: "Default" },
                    { scope: "sales", name: "Sales" },
                    { scope: "purchase", name: "Purchase" },
                    { scope: "expense", name: "Expense" },
                ];
                for (const t of tags) {
                    await client.query(`
            insert into tags (tenant_id, scope, name)
            values ($1,$2,$3)
            on conflict (tenant_id, scope, name)
            do update set is_active = true, updated_at = now()
            `, [tenantId, t.scope, t.name]);
                }
            }
            catch (err) {
                if (err?.code !== "42P01")
                    throw err;
            }
            await client.query("commit");
            process.stdout.write(`seeded tenant=${tenantId} admin=${userId} email=${email}\n`);
        }
        catch (err) {
            await client.query("rollback");
            throw err;
        }
    });
}
await main();
