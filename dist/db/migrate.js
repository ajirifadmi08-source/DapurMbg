import fs from "node:fs/promises";
import path from "node:path";
import url from "node:url";
import pg from "pg";
import { withClient } from "./pool.js";
import { env } from "../config.js";
const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, "../../migrations");
function getDbNameFromConnString(connString) {
    const u = new URL(connString);
    const p = u.pathname || "";
    const db = p.startsWith("/") ? p.slice(1) : p;
    return db || "postgres";
}
function buildConnStringWithDb(connString, dbName) {
    const u = new URL(connString);
    u.pathname = "/" + dbName;
    return u.toString();
}
function quoteIdent(name) {
    return '"' + String(name).replaceAll('"', '""') + '"';
}
async function ensureDatabaseExists() {
    const targetDb = getDbNameFromConnString(env.DATABASE_URL);
    const adminConn = buildConnStringWithDb(env.DATABASE_URL, "postgres");
    const pool = new pg.Pool({
        connectionString: adminConn,
        max: 1,
        idleTimeoutMillis: 5_000,
        connectionTimeoutMillis: 10_000,
    });
    const client = await pool.connect();
    try {
        const existsRes = await client.query(`select exists(select 1 from pg_database where datname = $1) as "exists"`, [targetDb]);
        const exists = Boolean(existsRes.rows[0]?.exists);
        if (!exists) {
            await client.query(`create database ${quoteIdent(targetDb)}`);
            process.stdout.write(`created database ${targetDb}\n`);
        }
    }
    finally {
        client.release();
        await pool.end();
    }
}
async function ensureMigrationsTable() {
    await withClient((client) => client.query(`
      create table if not exists schema_migrations (
        id text primary key,
        applied_at timestamptz not null default now()
      );
    `));
}
async function getApplied() {
    const rows = await withClient(async (client) => {
        const res = await client.query("select id from schema_migrations order by applied_at asc");
        return res.rows;
    });
    return new Set(rows.map((r) => r.id));
}
async function applyMigration(id, sql) {
    await withClient(async (client) => {
        await client.query("begin");
        try {
            await client.query(sql);
            await client.query("insert into schema_migrations (id) values ($1)", [
                id,
            ]);
            await client.query("commit");
        }
        catch (err) {
            await client.query("rollback");
            throw err;
        }
    });
}
async function main() {
    try {
        await ensureMigrationsTable();
    }
    catch (err) {
        const code = err && typeof err === "object" ? String(err.code || "") : "";
        if (code === "3D000") {
            await ensureDatabaseExists();
            await ensureMigrationsTable();
        }
        else {
            throw err;
        }
    }
    const applied = await getApplied();
    let files = await fs.readdir(migrationsDir);
    files = files.filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
        if (applied.has(file))
            continue;
        const sql = await fs.readFile(path.join(migrationsDir, file), "utf8");
        await applyMigration(file, sql);
        process.stdout.write(`applied ${file}\n`);
    }
}
await main();
