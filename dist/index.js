import "dotenv/config";
import { buildServer } from "./server.js";
import { env } from "./config.js";
const server = await buildServer();
try {
    await server.listen({ host: env.HOST, port: env.PORT });
}
catch (err) {
    server.log.error(err);
    process.exit(1);
}
