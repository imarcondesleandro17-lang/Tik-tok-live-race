import express from "express";
import http from "http";
import { WebSocketServer } from "ws";
import { TikTokLiveConnection, WebcastEvent } from "tiktok-live-connector";

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });
app.use(express.json());
app.use(express.static("public"));

let live = null;
let connecting = false;
let activeUser = "";

function sendAll(data) {
  const message = JSON.stringify(data);
  for (const socket of wss.clients) {
    if (socket.readyState === 1) socket.send(message);
  }
}

function cleanUser(value) {
  return String(value || "").trim().replace(/^@/, "");
}

app.post("/api/connect", async (req, res) => {
  const username = cleanUser(req.body.username);
  if (!/^[a-zA-Z0-9._]{2,24}$/.test(username)) {
    return res.status(400).json({ error: "Digite um @ válido do TikTok." });
  }
  if (connecting) return res.status(409).json({ error: "Aguarde a tentativa de conexão atual." });

  connecting = true;
  try {
    if (live) {
      await live.disconnect().catch(() => {});
      live = null;
    }
    activeUser = username;
    const conn = new TikTokLiveConnection(username);
    live = conn;

    conn.on("connected", (state) => sendAll({
      type: "status", connected: true, username, roomId: state?.roomId || null
    }));
    conn.on("disconnected", () => sendAll({
      type: "status", connected: false, username, message: "A transmissão foi desconectada."
    }));
    conn.on("error", (error) => sendAll({
      type: "notice", message: error?.message || "Erro recebido da conexão."
    }));

    conn.on(WebcastEvent.CHAT, (data) => sendAll({
      type: "chat",
      user: data?.user?.displayId || data?.user?.uniqueId || data?.user?.nickname || "Espectador",
      uniqueId: data?.user?.uniqueId || data?.user?.displayId || "",
      comment: String(data?.content ?? data?.comment ?? "").slice(0, 280)
    }));

    conn.on(WebcastEvent.GIFT, (data) => sendAll({
      type: "gift",
      user: data?.user?.displayId || data?.user?.uniqueId || data?.user?.nickname || "Espectador",
      gift: data?.giftDetails?.giftName || data?.giftName || data?.gift?.name || "presente",
      repeat: Number(data?.repeatCount || data?.repeat_count || 1),
      diamondCount: Number(data?.diamondCount || data?.giftDetails?.diamondCount || data?.gift?.diamondCount || 1)
    }));

    conn.on(WebcastEvent.LIKE, (data) => sendAll({
      type: "like",
      user: data?.user?.displayId || data?.user?.uniqueId || data?.user?.nickname || "Espectador",
      count: Number(data?.likeCount || data?.count || 1),
      total: Number(data?.totalLikeCount || 0)
    }));

    conn.on(WebcastEvent.MEMBER, (data) => sendAll({
      type: "member",
      user: data?.user?.displayId || data?.user?.uniqueId || data?.user?.nickname || "Espectador"
    }));

    await conn.connect();
    res.json({ ok: true, username });
  } catch (error) {
    if (live) await live.disconnect().catch(() => {});
    live = null;
    activeUser = "";
    res.status(500).json({ error: error?.message || "Não foi possível conectar. Verifique se a conta está ao vivo." });
  } finally {
    connecting = false;
  }
});

app.post("/api/disconnect", async (_req, res) => {
  if (live) await live.disconnect().catch(() => {});
  live = null;
  activeUser = "";
  sendAll({ type: "status", connected: false, message: "Painel desconectado." });
  res.json({ ok: true });
});

app.get("/api/status", (_req, res) => {
  res.json({ connected: Boolean(live), username: activeUser });
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`LIVE RACE Neon aberto em http://localhost:${port}`));
