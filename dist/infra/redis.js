import { createClient } from "redis";
import { env } from "../config.js";
let client = null;
let connectPromise = null;
async function ensureConnected() {
    if (!env.REDIS_URL)
        return null;
    if (!client) {
        client = createClient({ url: env.REDIS_URL });
        client.on("error", () => { });
    }
    if (!connectPromise) {
        connectPromise = client.connect().then(() => { }).catch(() => { });
    }
    await connectPromise;
    return client;
}
export async function redisTrySetDedupKey(key, ttlMs) {
    const c = await ensureConnected();
    if (!c)
        return null;
    try {
        const res = await c.set(key, "1", { NX: true, PX: ttlMs });
        return res === "OK";
    }
    catch {
        return null;
    }
}
export async function redisPublishJson(channel, payload) {
    const c = await ensureConnected();
    if (!c)
        return false;
    try {
        await c.publish(channel, JSON.stringify(payload ?? null));
        return true;
    }
    catch {
        return false;
    }
}
