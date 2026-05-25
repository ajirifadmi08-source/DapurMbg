[#] Debug Session: dev-server-not-running

[OPEN]

## Symptom
- User report: "tidak bisa jalan" when accessing localhost / running dev server.

## Expected
- `npm run dev` starts successfully and UI accessible on `http://localhost:3000/ui/login`.

## Hypotheses (falsifiable)
1. Port 3000 is already in use and the dev server fails to bind.
2. Postgres (Docker) is not running on required port and migrations/seed fail, stopping the dev script.
3. Node/npm dependency state is broken (node_modules missing/corrupt) causing tsx/fastify startup failure.
4. Environment variables/config validation fails at startup (e.g., DATABASE_URL/JWT_SECRET) causing process exit.
5. Windows permission/path issues (PowerShell scripts in npm scripts) stop the `dev` chain.

## Evidence to Collect
- Full console output of `npm run dev`
- Status of port 3000 listener
- Postgres container status + port 5434 listener

## Notes
- Do not change business logic until runtime evidence is collected.

