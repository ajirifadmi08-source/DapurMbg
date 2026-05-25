import type { FastifyRequest } from "fastify";

type RouteConfig = {
  public?: boolean;
};

export async function authHook(req: FastifyRequest) {
  const config = req.routeOptions.config as RouteConfig | undefined;
  if (config?.public) return;
  const url = req.url || "";
  if (url.startsWith("/@vite/")) return;
  if (url === "/favicon.ico" || url === "/robots.txt") return;

  try {
    const payload = await req.jwtVerify<{
      userId: string;
      tenantId: string;
      roles: string[];
    }>();
    const tenantId = req.tenantId ?? payload.tenantId;
    if (!tenantId) {
      throw req.server.httpErrors.unauthorized("missing tenant");
    }
    if (payload.tenantId !== tenantId) {
      throw req.server.httpErrors.forbidden("tenant mismatch");
    }
    if (!payload.userId) {
      throw req.server.httpErrors.unauthorized("invalid token");
    }

    req.tenantId = tenantId;
    req.user = { userId: payload.userId, tenantId, roles: payload.roles ?? [] };
  } catch (err: any) {
    throw req.server.httpErrors.unauthorized(err?.message ?? "unauthorized");
  }
}
