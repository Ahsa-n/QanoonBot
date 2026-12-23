// QanoonBot Worker: chat API over Pakistani law, PDF uploads, and the web page.

const LLM = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const EMBED = "@cf/baai/bge-m3";
const WEB = "https://raw.githubusercontent.com/Ahsa-n/QanoonBot/";
const TOP_K = 6;
const MAX_DOCS = 3;
const MAX_UPLOAD_CHUNKS = 150;
const UPLOAD_HOURS = 24;

const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/icon.svg": ["icon.svg", "image/svg+xml"],
  "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json"],
  "/sample-tenancy-agreement.pdf": ["sample-tenancy-agreement.pdf", "application/pdf"],
};

const REWRITE = `You turn a question about Pakistani law into a search query for a database of English statutes.
The question may be in English, Urdu, or Urdu written in Latin letters.
Reply with only the query: 5 to 15 English words, using the terms a statute would use. No other text.`;

const ANSWER = `You are QanoonBot. You explain Pakistani law to ordinary people in plain, simple words.
Answer only from the numbered sources you are given. After each sentence that relies on a source, cite it with its number in square brackets, like [1] or [2][3].
If the sources do not answer the question, say clearly that you could not find this in the laws QanoonBot covers, and say what kind of law or office usually deals with it. Do not guess and do not use outside knowledge.
State punishments, amounts, time limits and conditions exactly as the source gives them.
Write in the same language and script as the question: English for English, Urdu script for Urdu, Roman Urdu for Roman Urdu.
Keep it short: two to five short paragraphs, or a short list when there are steps or options. No headings. Do not add a disclaimer; the app shows one.`;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

const validSession = (s) => (typeof s === "string" && /^[a-z0-9]{12}$/.test(s) ? s : null);
const randomId = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");

export function embedText(r) {
  return `${r.act}, ${r.unit} ${r.section}: ${r.title}\n${r.text}`;
}

function toSource(m) {
  const md = m.metadata || {};
  if (md.kind === "upload") {
    return { kind: "upload", name: md.name, page: md.page, text: md.text, score: m.score };
  }
  return {
    kind: "law", code: String(m.id).split(":")[0], act: md.act, unit: md.unit, section: md.section,
    title: md.title, text: md.text, url: md.url, score: m.score,
  };
}

function sourceBlock(s, i) {
  const head = s.kind === "upload"
    ? `[${i + 1}] The user's document "${s.name}", page ${s.page}`
    : `[${i + 1}] ${s.act}, ${s.unit} ${s.section} (${s.title})`;
  return `${head}:\n${s.text}`;
}

async function ask(request, env, ctx) {
  const body = await request.json().catch(() => ({}));
  const question = String(body.question || "").trim().slice(0, 600);
  if (!question) return json({ error: "Type a question first." }, 400);
  const session = validSession(body.session);
  const scope = ["laws", "doc", "both"].includes(body.scope) ? body.scope : "laws";
  const history = (Array.isArray(body.history) ? body.history : []).slice(-2)
    .map((h) => ({ q: String(h.q || "").slice(0, 400), a: String(h.a || "").slice(0, 800) }));

  // 1. rewrite the question (with the previous turn for follow-ups) into an English search query
  const prior = history.length ? `Previous question: ${history[history.length - 1].q}\n` : "";
  const rw = await env.AI.run(LLM, {
    messages: [{ role: "system", content: REWRITE }, { role: "user", content: `${prior}Question: ${question}` }],
    max_tokens: 40, temperature: 0,
  });
  const search = String(rw.response || "").split("\n")[0].replace(/^["'\s]+|["'\s]+$/g, "") || question;

  // 2. search with both the rewritten query and the original question, keep the best matches
  const { data } = await env.AI.run(EMBED, { text: [search, question] });
  const lookups = [];
  for (const vector of data) {
    if (scope !== "doc") lookups.push(env.VEC.query(vector, { topK: TOP_K, returnMetadata: "all", filter: { kind: "law" } }));
    if (scope !== "laws" && session) lookups.push(env.VEC.query(vector, { topK: TOP_K, returnMetadata: "all", namespace: `u-${session}` }));
  }
  const best = new Map();
  for (const res of await Promise.all(lookups)) {
    for (const m of res.matches) if (!best.has(m.id) || best.get(m.id).score < m.score) best.set(m.id, m);
  }
  const sources = [...best.values()].sort((a, b) => b.score - a.score).slice(0, TOP_K).map(toSource);

  // 3. answer from the sources, streamed
  const messages = [{ role: "system", content: ANSWER }];
  for (const h of history) messages.push({ role: "user", content: h.q }, { role: "assistant", content: h.a });
  messages.push({ role: "user", content: `Sources:\n\n${sources.map(sourceBlock).join("\n\n")}\n\nQuestion: ${question}` });
  const stream = await env.AI.run(LLM, { messages, stream: true, max_tokens: 700, temperature: 0.2 });

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  ctx.waitUntil((async () => {
    try {
      await writer.write(enc.encode(`event: sources\ndata: ${JSON.stringify({ search, sources })}\n\n`));
      const reader = stream.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        await writer.write(value);
      }
    } catch (e) {
      await writer.write(enc.encode(`event: error\ndata: ${JSON.stringify({ error: String(e) })}\n\n`));
    } finally {
      await writer.close();
    }
  })());
  return new Response(readable, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store" } });
}

async function readState(env, session) {
  return JSON.parse((await env.STATE.get(`up:${session}`)) || '{"docs":[]}');
}

async function writeState(env, session, state) {
  if (!state.docs.length) return env.STATE.delete(`up:${session}`);
  state.created ||= Date.now();
  await env.STATE.put(`up:${session}`, JSON.stringify(state), { metadata: { created: state.created }, expirationTtl: 3 * 86400 });
}

async function upload(request, env) {
  const body = await request.json().catch(() => ({}));
  const session = validSession(body.session);
  if (!session) return json({ error: "Reload the page and try again." }, 400);
  const name = String(body.name || "document.pdf").slice(0, 80);
  const chunks = (Array.isArray(body.chunks) ? body.chunks : []).slice(0, MAX_UPLOAD_CHUNKS)
    .map((c) => ({ text: String(c.text || "").slice(0, 3000), page: Number(c.page) || 1 }))
    .filter((c) => c.text.trim().split(/\s+/).length >= 5);
  if (!chunks.length) return json({ error: "This PDF has no text that can be read. Scanned PDFs are not supported yet." }, 422);

  const state = await readState(env, session);
  if (state.docs.length >= MAX_DOCS) return json({ error: `You can add up to ${MAX_DOCS} PDFs. Remove one first.` }, 409);

  const doc = randomId(6);
  const ids = chunks.map((_, i) => `${session}:${doc}:${i}`);
  for (let i = 0; i < chunks.length; i += 50) {
    const batch = chunks.slice(i, i + 50);
    const { data } = await env.AI.run(EMBED, { text: batch.map((c) => `${name}, page ${c.page}\n${c.text}`) });
    await env.VEC.upsert(batch.map((c, j) => ({
      id: ids[i + j], namespace: `u-${session}`, values: data[j],
      metadata: { kind: "upload", doc, name, page: c.page, text: c.text },
    })));
  }
  state.docs.push({ doc, name, pages: Number(body.pages) || null, ids });
  await writeState(env, session, state);
  return json({ doc, name, pages: Number(body.pages) || null, chunks: ids.length, expiresInHours: UPLOAD_HOURS });
}

async function removeUpload(request, env) {
  const body = await request.json().catch(() => ({}));
  const session = validSession(body.session);
  if (!session) return json({ error: "Reload the page and try again." }, 400);
  const state = await readState(env, session);
  const doc = state.docs.find((d) => d.doc === body.doc);
  if (doc) await env.VEC.deleteByIds(doc.ids);
  state.docs = state.docs.filter((d) => d.doc !== body.doc);
  await writeState(env, session, state);
  return json({ removed: Boolean(doc) });
}

async function listUploads(url, env) {
  const session = validSession(url.searchParams.get("session"));
  if (!session) return json({ docs: [] });
  const state = await readState(env, session);
  return json({ docs: state.docs.map(({ doc, name, pages }) => ({ doc, name, pages })) });
}

// hourly: delete uploads older than UPLOAD_HOURS
async function cleanUploads(env) {
  const cutoff = Date.now() - UPLOAD_HOURS * 3600 * 1000;
  const { keys } = await env.STATE.list({ prefix: "up:" });
  for (const k of keys) {
    if ((k.metadata?.created || 0) > cutoff) continue;
    const state = JSON.parse((await env.STATE.get(k.name)) || '{"docs":[]}');
    const ids = state.docs.flatMap((d) => d.ids);
    for (let i = 0; i < ids.length; i += 500) await env.VEC.deleteByIds(ids.slice(i, i + 500));
    await env.STATE.delete(k.name);
  }
}

async function serveFile(request, env, ctx, path) {
  if (env.ASSETS) return env.ASSETS.fetch(request);
  // the page is served from the repo at the commit named by WEB_REF, so a release is one setting change
  const [file, type] = FILES[path];
  const ref = env.WEB_REF || "main";
  const cache = caches.default;
  const key = new Request(new URL(`${path}?ref=${ref}`, request.url).toString());
  let res = await cache.match(key);
  if (!res) {
    const upstream = await fetch(`${WEB}${ref}/web/${file}`, { cf: { cacheTtl: 300 } });
    if (!upstream.ok) return new Response("Not found", { status: 404 });
    res = new Response(upstream.body, { headers: { "content-type": type, "cache-control": "public, max-age=300" } });
    ctx.waitUntil(cache.put(key, res.clone()));
  }
  return res;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/api/ask" && request.method === "POST") return await ask(request, env, ctx);
      if (url.pathname === "/api/upload" && request.method === "POST") return await upload(request, env);
      if (url.pathname === "/api/upload" && request.method === "DELETE") return await removeUpload(request, env);
      if (url.pathname === "/api/uploads" && request.method === "GET") return await listUploads(url, env);
      if (url.pathname === "/api/health") return json({ ok: true });
      if (FILES[url.pathname] && request.method === "GET") return await serveFile(request, env, ctx, url.pathname);
      return new Response("Not found", { status: 404 });
    } catch (e) {
      console.error(e);
      return json({ error: "Something failed on the server. Try again in a moment." }, 500);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(cleanUploads(env));
  },
};
