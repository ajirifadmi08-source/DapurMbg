import "@fastify/jwt";

declare module "fastify" {
  interface FastifyRequest {
    tenantId?: string;
    user?: {
      userId: string;
      tenantId: string;
      roles: string[];
    };
  }
}

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: {
      userId: string;
      tenantId: string;
      roles: string[];
    };
    user: {
      userId: string;
      tenantId: string;
      roles: string[];
    };
  }
}
