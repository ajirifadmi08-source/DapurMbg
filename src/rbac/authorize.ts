import type { FastifyRequest } from "fastify";

export function requireRoles(req: FastifyRequest, anyOf: string[]) {
  const roles = req.user?.roles ?? [];
  for (const role of anyOf) {
    if (roles.includes(role)) return;
  }
  throw req.server.httpErrors.forbidden("insufficient role");
}
