export async function authHook(req) {
    const config = req.routeOptions.config;
    if (config?.public)
        return;
    const url = req.url || "";
    if (url.startsWith("/@vite/"))
        return;
    if (url === "/favicon.ico" || url === "/robots.txt")
        return;
    try {
        const payload = await req.jwtVerify();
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
    }
    catch (err) {
        throw req.server.httpErrors.unauthorized(err?.message ?? "unauthorized");
    }
}
