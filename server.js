// Servidor do Contexto Marvel (salas online). Sem dependências: só Node 18+.
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const PORT = process.env.PORT || 3000;
const INDEX = path.join(__dirname, "public", "index.html");
const TARGET = 5; // acertos para vencer a partida online
const rooms = new Map();
const A = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const newCode = () => { let c; do { c = Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join(""); } while (rooms.has(c)); return c; };
const clean = s => String(s || "").replace(/[<>&"'`]/g, "").trim().slice(0, 14) || "Jogador";
const online = p => p.clients.size > 0;
const hex = n => crypto.randomBytes(n).toString("hex");
const freeCol = r => { for (let c = 0; c < 4; c++) if (!r.players.some(p => p.col === c)) return c; return 0; };
const say = (r, t) => { r.chat.push({ s: 1, t }); if (r.chat.length > 50) r.chat.shift(); };
const newPlayer = (r, name, did) => ({ id: hex(12), uid: hex(4), did, name: clean(name), col: freeCol(r), clients: new Set() });

function snap(r, pid) {
  return {
    code: r.code, phase: r.phase, host: 0, you: r.players.findIndex(p => p.id === pid),
    players: r.players.map(p => p.name), online: r.players.map(online),
    uids: r.players.map(p => p.uid), colors: r.players.map(p => p.col),
    n: r.n, secret: r.phase === "lobby" ? null : r.secret, turn: r.turn,
    guesses: r.guesses, hints: r.hints, winner: r.winner, winnerName: r.winnerName,
    scores: r.players.map((_, i) => r.scores[i] || 0), round: r.round, matchOver: r.matchOver, target: TARGET, chat: r.chat
  };
}
function broadcast(r) {
  r.touched = Date.now();
  for (const p of r.players) for (const res of p.clients) res.write(`data: ${JSON.stringify(snap(r, p.id))}\n\n`);
}
const send = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
const fail = (res, msg, code = 400) => send(res, code, { error: msg });

function removePlayer(r, k, why) {
  const p = r.players[k];
  if (why) { for (const res of p.clients) { res.write(`data: ${JSON.stringify({ kicked: why })}\n\n`); res.end(); } p.clients.clear(); }
  r.players.splice(k, 1); r.scores.splice(k, 1);
  for (const g of r.guesses) { if (g.p === k) { g.p = -1; g.n = p.name; } else if (g.p > k) g.p--; }
  if (r.winner != null && r.winner >= 0) { if (r.winner === k) r.winner = -1; else if (r.winner > k) r.winner--; }
  if (r.turn > k) r.turn--;
  if (r.turn >= r.players.length) r.turn = 0;
  if (r.players.length < 2 && r.phase !== "lobby")
    Object.assign(r, { phase: "lobby", scores: r.players.map(() => 0), round: 1, matchOver: false, guesses: [], hints: 0, winner: null, turn: 0 });
}

function body(req) {
  return new Promise(ok => {
    let d = ""; req.on("data", c => { d += c; if (d.length > 10000) req.destroy(); });
    req.on("end", () => { try { ok(JSON.parse(d || "{}")); } catch { ok({}); } });
  });
}

async function api(req, res, name) {
  const b = await body(req);
  const did = String(b.did || "").slice(0, 40);
  if (name === "create") {
    const r = { code: newCode(), phase: "lobby", players: [], n: 0, secret: 0, turn: 0, guesses: [], hints: 0, winner: null, winnerName: "", scores: [], round: 1, matchOver: false, chat: [], banned: new Set(), touched: Date.now() };
    const p = newPlayer(r, b.name, did); r.players.push(p); r.scores.push(0); rooms.set(r.code, r);
    return send(res, 200, { code: r.code, pid: p.id });
  }
  if (name === "join") {
    const r = rooms.get(String(b.room || "").toUpperCase());
    if (!r) return fail(res, "Sala não encontrada. Confira o código.", 404);
    const old = b.rpid && r.players.find(p => p.id === b.rpid);
    if (old) return send(res, 200, { code: r.code, pid: old.id }); // voltou: mesmo jogador
    if (did && r.banned.has(did)) return fail(res, "Você foi banido desta sala.", 403);
    if (r.players.length >= 4) return fail(res, "Sala cheia (máximo de 4 jogadores).");
    const p = newPlayer(r, b.name, did); r.players.push(p); r.scores.push(0);
    say(r, `${p.name} entrou na sala`); broadcast(r);
    return send(res, 200, { code: r.code, pid: p.id });
  }
  const r = rooms.get(String(b.code || "")); if (!r) return fail(res, "Sala não encontrada.", 404);
  const me = r.players.findIndex(p => p.id === b.pid); if (me < 0) return fail(res, "Jogador inválido.", 403);
  if (name === "state") return send(res, 200, snap(r, b.pid));
  if (name === "start") {
    if (me !== 0) return fail(res, "Só o anfitrião pode iniciar.");
    if (r.players.length < 2) return fail(res, "Chame pelo menos mais 1 amigo.");
    const n = Math.floor(+b.n); if (!(n >= 10 && n <= 1000)) return fail(res, "Dados inválidos.");
    if (r.phase === "lobby" || r.matchOver) { r.scores = r.players.map(() => 0); r.round = 1; r.matchOver = false; }
    else if (r.phase === "done") r.round++;
    Object.assign(r, { phase: "play", n, secret: crypto.randomInt(n), turn: (r.round - 1) % r.players.length, guesses: [], hints: 0, winner: null, winnerName: "" });
  } else if (name === "guess") {
    const i = Math.floor(+b.idx);
    if (r.phase !== "play") return fail(res, "A partida não está em andamento.");
    if (r.turn !== me) return fail(res, "Aguarde a sua vez.");
    if (!(i >= 0 && i < r.n)) return fail(res, "Personagem inválido.");
    if (r.guesses.some(g => g.i === i)) return fail(res, "Esse personagem já foi tentado.");
    r.guesses.push({ i, p: me });
    if (i === r.secret) { r.phase = "done"; r.winner = me; r.winnerName = r.players[me].name; r.scores[me] = (r.scores[me] || 0) + 1; if (r.scores[me] >= TARGET) r.matchOver = true; }
    else r.turn = (r.turn + 1) % r.players.length;
  } else if (name === "hint") {
    if (r.phase !== "play") return fail(res, "A partida não está em andamento.");
    if (r.hints >= 5) return fail(res, "Limite de 5 dicas por rodada atingido.");
    r.hints++;
  } else if (name === "giveup") {
    if (me !== 0) return fail(res, "Só o anfitrião pode desistir.");
    if (r.phase === "play") { r.phase = "done"; r.winner = null; r.winnerName = ""; }
  } else if (name === "skip") {
    if (r.phase !== "play" || r.turn === me || online(r.players[r.turn])) return fail(res, "Não é possível pular agora.");
    r.turn = (r.turn + 1) % r.players.length;
  } else if (name === "chat") {
    const t = String(b.text || "").trim().slice(0, 200);
    if (!t) return fail(res, "Mensagem vazia.");
    const now = Date.now(); if (now - (r.players[me].lastChat || 0) < 400) return fail(res, "Devagar!");
    r.players[me].lastChat = now; r.chat.push({ u: r.players[me].uid, n: r.players[me].name, c: r.players[me].col, t }); if (r.chat.length > 50) r.chat.shift();
  } else if (name === "leave") {
    say(r, `${r.players[me].name} saiu da sala`); removePlayer(r, me);
    if (!r.players.length) { rooms.delete(r.code); return send(res, 200, { ok: true }); }
  } else if (name === "kick" || name === "ban") {
    if (me !== 0) return fail(res, "Só o anfitrião pode expulsar ou banir.");
    const k = r.players.findIndex(p => p.uid === b.target);
    if (k < 1) return fail(res, "Jogador não encontrado.");
    const t = r.players[k];
    if (name === "ban" && t.did) r.banned.add(t.did);
    say(r, `${t.name} foi ${name === "ban" ? "banido" : "expulso"} da sala`);
    removePlayer(r, k, name);
  } else return fail(res, "Ação desconhecida.", 404);
  broadcast(r); send(res, 200, { ok: true });
}

http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (req.method === "GET" && u.pathname === "/api/events") {
    const r = rooms.get(u.searchParams.get("code") || ""); const p = r && r.players.find(x => x.id === u.searchParams.get("pid"));
    if (!p) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 2000\n\n");
    p.clients.add(res); res.write(`data: ${JSON.stringify(snap(r, p.id))}\n\n`); broadcast(r);
    const ping = setInterval(() => res.write(": ping\n\n"), 20000);
    req.on("close", () => { clearInterval(ping); p.clients.delete(res); if (rooms.get(r.code) === r && r.players.includes(p)) broadcast(r); });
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
