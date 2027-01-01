import express, { Request, Response } from "express";
import { createServer } from "http";
import path from "path";
import QRCode from "qrcode";
import { WebSocket, WebSocketServer } from "ws";
import { ShowStore } from "./state";
import { ClientRole, ControlPatch, isShowMode } from "./types";

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const HEARTBEAT_MS = 15000;
const PUBLIC_DIR = path.join(__dirname, "..", "public");

interface ClientMeta {
  role: ClientRole | null;
  alive: boolean;
}

const store = new ShowStore();
const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });
const clients = new Map<WebSocket, ClientMeta>();

app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));
app.use(express.static(PUBLIC_DIR, { index: false, maxAge: 0, etag: true }));

function sendHtml(res: Response, file: string): void {
  res.sendFile(path.join(PUBLIC_DIR, file));
}

function guestCount(): number {
  let count = 0;
  for (const meta of clients.values()) {
    if (meta.role === "guest") {
      count += 1;
    }
  }
  return count;
}

function refreshGuestCount(): void {
  store.setGuestCount(guestCount());
}

function broadcast(payload: unknown): void {
  const data = JSON.stringify(payload);
  for (const socket of clients.keys()) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(data);
    }
  }
}

function parseControlBody(body: unknown): ControlPatch {
  if (!body || typeof body !== "object") {
    throw new Error("Expected a JSON object");
  }
  const input = body as Record<string, unknown>;
  const patch: ControlPatch = {};

  if (input.mode !== undefined) {
    if (!isShowMode(input.mode)) {
      throw new Error("Invalid mode");
    }
    patch.mode = input.mode;
  }
  if (input.upbeatBpm !== undefined) {
    patch.upbeatBpm = Number(input.upbeatBpm);
  }
  if (input.canonBpm !== undefined) {
    patch.canonBpm = Number(input.canonBpm);
  }
  if (input.transitionSeconds !== undefined) {
    patch.transitionSeconds = Number(input.transitionSeconds);
  }
  if (input.bpm !== undefined) {
    patch.bpm = Number(input.bpm);
  }

  return patch;
}

app.get("/health", (_req, res) => {
  res.status(200).json({ ok: true });
});

app.get("/api/time", (_req, res) => {
  const serverTime = Date.now();
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ serverTime, now: serverTime });
});

app.get("/api/state", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json(store.snapshot());
});

app.post("/api/control", (req: Request, res: Response) => {
  try {
    const state = store.applyControl(parseControlBody(req.body));
    res.status(200).json(state);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid control payload";
    res.status(400).json({ error: message });
  }
});

app.get("/api/qr.svg", async (req, res) => {
  const data = typeof req.query.data === "string" ? req.query.data : "";
  if (!data || data.length > 512) {
    res.status(400).json({ error: "Missing or invalid QR data" });
    return;
  }
  try {
    const svg = await QRCode.toString(data, {
      type: "svg",
      margin: 1,
      width: 720,
      errorCorrectionLevel: "H",
      color: { dark: "#2a2118", light: "#ffffff" },
    });
    res.setHeader("Cache-Control", "no-store");
    res.type("image/svg+xml").status(200).send(svg);
  } catch {
    res.status(500).json({ error: "Could not render QR code" });
  }
});

app.get("/favicon.ico", (_req, res) => {
  res.redirect(302, "/favicon.svg");
});

app.get("/", (_req, res) => sendHtml(res, "index.html"));
app.get("/control", (_req, res) => sendHtml(res, "control.html"));
app.get("/qr", (_req, res) => sendHtml(res, "qr.html"));

store.onChange((state) => {
  broadcast({ type: "state", state });
});

wss.on("connection", (socket) => {
  const meta: ClientMeta = { role: null, alive: true };
  clients.set(socket, meta);

  socket.send(
    JSON.stringify({
      type: "welcome",
      state: store.snapshot(),
    }),
  );

  socket.on("pong", () => {
    meta.alive = true;
  });

  socket.on("message", (raw) => {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(String(raw)) as Record<string, unknown>;
    } catch {
      return;
    }

    if (message.type === "hello") {
      const role = message.role;
      if (role === "guest" || role === "control" || role === "qr") {
        meta.role = role;
        refreshGuestCount();
        socket.send(
          JSON.stringify({
            type: "state",
            state: store.snapshot(),
          }),
        );
      }
      return;
    }

    if (message.type === "ping") {
      socket.send(
        JSON.stringify({
          type: "pong",
          t: message.t ?? null,
          serverTime: Date.now(),
        }),
      );
      return;
    }

    if (message.type === "control" && meta.role === "control") {
      try {
        store.applyControl(parseControlBody(message));
      } catch {
        socket.send(JSON.stringify({ type: "error", error: "Invalid control payload" }));
      }
    }
  });

  socket.on("close", () => {
    clients.delete(socket);
    refreshGuestCount();
  });

  socket.on("error", () => {
    clients.delete(socket);
    refreshGuestCount();
  });
});

const heartbeat = setInterval(() => {
  for (const [socket, meta] of clients) {
    if (!meta.alive) {
      socket.terminate();
      clients.delete(socket);
      continue;
    }
    meta.alive = false;
    if (socket.readyState === WebSocket.OPEN) {
      socket.ping();
    }
  }
  refreshGuestCount();
}, HEARTBEAT_MS);

heartbeat.unref();

server.listen(PORT, HOST, () => {
  console.log(`Grand Entrance light show listening on http://${HOST}:${PORT}`);
});

function shutdown(): void {
  clearInterval(heartbeat);
  wss.close();
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
