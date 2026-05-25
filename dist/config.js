import "dotenv/config";
import { z } from "zod";
const BaseEnvSchema = z.object({
    NODE_ENV: z.string().optional().default("development"),
    HOST: z.string().optional().default("0.0.0.0"),
    PORT: z.coerce.number().int().positive().optional().default(3000),
    DATABASE_URL: z.string().min(1).optional(),
    JWT_SECRET: z.string().min(16).optional(),
    REDIS_URL: z.string().min(1).optional(),
    SMTP_URL: z.string().min(1).optional(),
    SMTP_FROM: z.string().min(1).optional(),
    UPLOAD_DIR: z.string().min(1).optional().default("uploads"),
    DB_USE_RLS: z
        .enum(["true", "false"])
        .optional()
        .default("false")
        .transform((v) => v === "true"),
});
const parsed = BaseEnvSchema.parse(process.env);
const isProd = parsed.NODE_ENV === "production";
const DATABASE_URL = parsed.DATABASE_URL ??
    (isProd ? undefined : "postgres://postgres:postgres@localhost:5432/dapurmbg");
const JWT_SECRET = parsed.JWT_SECRET ??
    (isProd
        ? undefined
        : "dev-secret-change-me-please-32-chars-min");
if (isProd && !DATABASE_URL) {
    throw new Error("DATABASE_URL is required in production");
}
if (isProd && !JWT_SECRET) {
    throw new Error("JWT_SECRET is required in production");
}
export const env = {
    ...parsed,
    DATABASE_URL: DATABASE_URL,
    JWT_SECRET: JWT_SECRET,
};
