import Fastify from "fastify";
import cors from "@fastify/cors";
import sensible from "@fastify/sensible";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import { ZodError } from "zod";
import { env } from "./config.js";
import { healthRoutes } from "./routes/health.js";
import { authRoutes } from "./routes/auth.js";
import { hrRoutes, hrmsRoutes } from "./routes/hr.js";
import { opsRoutes } from "./routes/ops.js";
import { accountingRoutes } from "./routes/accounting.js";
import { uiRoutes } from "./routes/ui.js";
import { tenantContextHook } from "./tenancy/tenant.js";
import { authHook } from "./auth/middleware.js";
export async function buildServer() {
    const app = Fastify({
        logger: {
            level: env.NODE_ENV === "production" ? "info" : "debug",
        },
        trustProxy: true,
    });
    await app.register(cors, { origin: true, credentials: true });
    await app.register(sensible);
    await app.register(jwt, { secret: env.JWT_SECRET });
    await app.register(multipart, {
        limits: {
            fileSize: 10 * 1024 * 1024,
            files: 10,
        },
    });
    app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
        const raw = typeof body === "string" ? body : "";
        if (!raw)
            return done(null, {});
        try {
            return done(null, JSON.parse(raw));
        }
        catch (err) {
            return done(err);
        }
    });
    app.addHook("onRequest", tenantContextHook);
    app.addHook("preHandler", authHook);
    app.setErrorHandler((err, _req, reply) => {
        if (err instanceof ZodError) {
            const first = err.issues && err.issues[0] ? err.issues[0] : null;
            const msg = first?.message ? String(first.message) : "Invalid request";
            return reply.status(400).send({ error: msg, issues: err.issues });
        }
        return reply.send(err);
    });
    await app.register(healthRoutes, { prefix: "/health" });
    await app.register(authRoutes, { prefix: "/auth" });
    await app.register(hrRoutes, { prefix: "/hr" });
    await app.register(hrmsRoutes, { prefix: "/hrms" });
    await app.register(opsRoutes, { prefix: "/ops" });
    await app.register(accountingRoutes, { prefix: "/acc" });
    await app.register(uiRoutes, { prefix: "/ui" });
    return app;
}
