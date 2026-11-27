// Servidor do Contexto Marvel (salas online). Sem dependências: só Node 18+.
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const PORT = process.env.PORT || 3000;
const INDEX = path.join(__dirname, "public", "index.html");
const rooms = new Map();
const A = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const newCode = () => { let c; do { c = Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join(""); } while (rooms.has(c)); return c; };
const clean = s => String(s || "").replace(/[<>&"'`]/g, "").trim().slice(0, 14) || "Jogador";
const online = p => p.clients.size > 0;

function snap(r, pid) {
  return {
    code: r.code, phase: r.phase, host: 0, you: r.players.findIndex(p => p.id === pid),
    players: r.players.map(p => p.name), online: r.players.map(online),
    n: r.n, secret: r.phase === "lobby" ? null : r.secret, turn: r.turn,
    guesses: r.guesses, hints: r.hints, winner: r.winner
  };
}
function broadcast(r) {
  r.touched = Date.now();
  for (const p of r.players) for (const res of p.clients) res.write(`data: ${JSON.stringify(snap(r, p.id))}\n\n`);
}
const send = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
const fail = (res, msg, code = 400) => send(res, code, { error: msg });

function body(req) {
  return new Promise(ok => {
    let d = ""; req.on("data", c => { d += c; if (d.length > 10000) req.destroy(); });
    req.on("end", () => { try { ok(JSON.parse(d || "{}")); } catch { ok({}); } });
  });
}

async function api(req, res, name) {
  const b = await body(req);
  if (name === "create") {
    const r = { code: newCode(), phase: "lobby", players: [], n: 0, secret: 0, turn: 0, guesses: [], hints: 0, winner: null, touched: Date.now() };
    const p = { id: crypto.randomBytes(12).toString("hex"), name: clean(b.name), clients: new Set() };
    r.players.push(p); rooms.set(r.code, r);
    return send(res, 200, { code: r.code, pid: p.id });
  }
  if (name === "join") {
    const r = rooms.get(String(b.room || "").toUpperCase());
    if (!r) return fail(res, "Sala não encontrada. Confira o código.", 404);
    if (r.players.length >= 4) return fail(res, "Sala cheia (máximo de 4 jogadores).");
    const p = { id: crypto.randomBytes(12).toString("hex"), name: clean(b.name), clients: new Set() };
    r.players.push(p); broadcast(r);
    return send(res, 200, { code: r.code, pid: p.id });
  }
  const r = rooms.get(String(b.code || "")); if (!r) return fail(res, "Sala não encontrada.", 404);
  const me = r.players.findIndex(p => p.id === b.pid); if (me < 0) return fail(res, "Jogador inválido.", 403);
  if (name === "start") {
    if (me !== 0) return fail(res, "Só o anfitrião pode iniciar.");
    if (r.players.length < 2) return fail(res, "Chame pelo menos mais 1 amigo.");
    const n = Math.floor(+b.n); if (!(n >= 10 && n <= 1000)) return fail(res, "Dados inválidos.");
    Object.assign(r, { phase: "play", n, secret: crypto.randomInt(n), turn: 0, guesses: [], hints: 0, winner: null });
  } else if (name === "guess") {
    const i = Math.floor(+b.idx);
    if (r.phase !== "play") return fail(res, "A partida não está em andamento.");
    if (r.turn !== me) return fail(res, "Aguarde a sua vez.");
    if (!(i >= 0 && i < r.n)) return fail(res, "Personagem inválido.");
    if (r.guesses.some(g => g.i === i)) return fail(res, "Esse personagem já foi tentado.");
    r.guesses.push({ i, p: me });
    if (i === r.secret) { r.phase = "done"; r.winner = me; } else r.turn = (r.turn + 1) % r.players.length;
  } else if (name === "hint") {
    if (r.phase !== "play") return fail(res, "A partida não está em andamento.");
    if (r.hints < 20) r.hints++;
  } else if (name === "giveup") {
    if (me !== 0) return fail(res, "Só o anfitrião pode desistir.");
    if (r.phase === "play") { r.phase = "done"; r.winner = null; }
  } else if (name === "skip") {
    if (r.phase !== "play" || r.turn === me || online(r.players[r.turn])) return fail(res, "Não é possível pular agora.");
    r.turn = (r.turn + 1) % r.players.length;
  } else return fail(res, "Ação desconhecida.", 404);
  broadcast(r); send(res, 200, { ok: true });
}

http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (req.method === "GET" && u.pathname === "/api/events") {
    const r = rooms.get(u.searchParams.get("code") || ""); const p = r && r.players.find(x => x.id === u.searchParams.get("pid"));
    if (!p) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    p.clients.add(res); res.write(`data: ${JSON.stringify(snap(r, p.id))}\n\n`); broadcast(r);
    const ping = setInterval(() => res.write(": ping\n\n"), 20000);
    req.on("close", () => { clearInterval(ping); p.clients.delete(res); if (rooms.get(r.code) === r) broadcast(r); });
    return;
  }
  if (req.method === "POST" && u.pathname.startsWith("/api/")) return api(req, res, u.pathname.slice(5));
  if (req.method === "GET" && u.pathname === "/healthz") return send(res, 200, { ok: true });
  if (req.method === "GET" && (u.pathname === "/" || u.pathname === "/index.html")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return fs.createReadStream(INDEX).pipe(res);
  }
  res.writeHead(404); res.end("Not found");
}).listen(PORT, () => console.log("Contexto Marvel rodando na porta " + PORT));

setInterval(() => { for (const [c, r] of rooms) if (Date.now() - r.touched > 3 * 3600e3) rooms.delete(c); }, 600e3);
