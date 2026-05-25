import type { FastifyInstance } from "fastify";
import { withClient } from "../db/pool.js";

export async function healthRoutes(app: FastifyInstance) {
  app.get(
    "/",
    {
      config: { public: true },
    },
    async () => {
      return { ok: true };
    },
  );

  app.get(
    "/db",
    {
      config: { public: true },
    },
    async () => {
      try {
        await withClient(async (client) => {
          await client.query("select 1");
        });
        return { ok: true, db: "up" };
      } catch (err: any) {
        const code = err && typeof err === "object" ? String(err.code || "") : "";
        return {
          ok: false,
          db: "down",
          code: code || null,
          message: err && typeof err === "object" ? String(err.message || "") : String(err || ""),
        };
      }
    },
  );
}
