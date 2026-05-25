import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

function parseArgs(argv) {
  const out = { session: "", port: 7777, outdir: ".dbg", clean: false, idle: 0, remote: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--session") out.session = String(argv[++i] || "");
    else if (a === "--port") out.port = Number(argv[++i] || 7777);
    else if (a === "--outdir") out.outdir = String(argv[++i] || ".dbg");
    else if (a === "--clean") out.clean = true;
    else if (a === "--idle") out.idle = Number(argv[++i] || 0);
    else if (a === "--remote") out.remote = true;
  }
  if (!out.session) throw new Error("--session is required");
  if (!Number.isFinite(out.port) || out.port <= 0) throw new Error("--port invalid");
  return out;
}

function nowMs() {
  return Date.now();
}

function getLocalIp() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    const list = ifaces[name] || [];
    for (const x of list) {
      if (!x || x.internal) continue;
      if (x.family === "IPv4") return x.address;
    }
  }
  return "127.0.0.1";
}

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function writeEnvFile(outdirAbs, sessionId, apiUrl) {
  const envFile = path.join(outdirAbs, `${sessionId}.env`);
  fs.writeFileSync(envFile, `DEBUG_SERVER_URL=${apiUrl}\nDEBUG_SESSION_ID=${sessionId}\n`, "utf8");
  return envFile;
}

function startServer({ session, port, outdir, clean, idle, remote }) {
  const host = remote ? "0.0.0.0" : "127.0.0.1";
  const outdirAbs = path.resolve(process.cwd(), outdir);
  ensureDir(outdirAbs);

  const logFile = path.join(outdirAbs, `trae-debug-log-${session}.ndjson`);
  if (clean) fs.writeFileSync(logFile, "", "utf8");

  let lastActivity = nowMs();
  const idleMs = Math.max(0, Number(idle || 0)) * 1000;
  const apiUrl = `http://${remote ? getLocalIp() : "127.0.0.1"}:${port}/event`;
  const envFile = writeEnvFile(outdirAbs, session, apiUrl);

  const corsHeaders = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "Content-Type",
  };

  const server = http.createServer((req, res) => {
    if (!req.url) {
      res.writeHead(404, corsHeaders);
      res.end("not found");
      return;
    }

    if (req.method === "GET" && req.url === "/health") {
      lastActivity = nowMs();
      res.writeHead(200, { "content-type": "application/json", ...corsHeaders });
      res.end(JSON.stringify({ ok: true, sessionId: session, logFile }));
      return;
    }

    if (req.url === "/event" && req.method === "OPTIONS") {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }

    if (req.url === "/event" && req.method === "POST") {
      let raw = "";
      req.on("data", (c) => {
        raw += c;
        if (raw.length > 2_000_000) req.destroy(new Error("payload too large"));
      });
      req.on("end", () => {
        lastActivity = nowMs();
        let obj;
        try {
          obj = JSON.parse(raw || "{}");
        } catch {
          res.writeHead(400, corsHeaders);
          res.end("invalid json");
          return;
        }
        if (!obj.ts) obj.ts = nowMs();
        if (!obj.sessionId) obj.sessionId = session;
        const line = JSON.stringify(obj) + "\n";
        try {
          fs.appendFileSync(logFile, line, "utf8");
        } catch {
          res.writeHead(500, corsHeaders);
          res.end("write failed");
          return;
        }
        res.writeHead(200, corsHeaders);
        res.end("ok");
      });
      return;
    }

    res.writeHead(404, corsHeaders);
    res.end("not found");
  });

  server.listen(port, host, () => {
    const info = {
      api_url: apiUrl,
      session_id: session,
      log_dir: outdirAbs,
      log_file: logFile,
      env_file: envFile,
    };
    process.stdout.write("@@DEBUG_SERVER_INFO\n");
    process.stdout.write(JSON.stringify(info, null, 2) + "\n");
    process.stdout.write("@@END_DEBUG_SERVER_INFO\n");
  });

  if (idleMs > 0) {
    setInterval(() => {
      const since = nowMs() - lastActivity;
      if (since >= idleMs) process.exit(0);
    }, 1000).unref();
  }
}

startServer(parseArgs(process.argv));
