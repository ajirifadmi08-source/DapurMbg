import { createClient, type RedisClientType } from "redis";
import { env } from "../config.js";

let client: RedisClientType | null = null;
let connectPromise: Promise<void> | null = null;

async function ensureConnected() {
  if (!env.REDIS_URL) return null;
  if (!client) {
    client = createClient({ url: env.REDIS_URL });
    client.on("error", () => {});
  }
  if (!connectPromise) {
    connectPromise = client.connect().then(() => {}).catch(() => {});
  }
  await connectPromise;
  return client;
}

export async function redisTrySetDedupKey(key: string, ttlMs: number) {
  const c = await ensureConnected();
  if (!c) return null;
  try {
    const res = await c.set(key, "1", { NX: true, PX: ttlMs });
    return res === "OK";
  } catch {
    return null;
  }
}

export async function redisPublishJson(channel: string, payload: any) {
  const c = await ensureConnected();
  if (!c) return false;
  try {
    await c.publish(channel, JSON.stringify(payload ?? null));
    return true;
  } catch {
    return false;
  }
}

