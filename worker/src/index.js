// QanoonBot Worker: chat API over Pakistani law, PDF uploads, and the web page.

const LLM = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const EMBED = "@cf/baai/bge-m3";
const PICKER = "@cf/meta/llama-3.1-8b-instruct-fast";
const WEB = "https://raw.githubusercontent.com/Ahsa-n/QanoonBot/";
const TOP_K = 6;
const POOL = 20;
const CANDIDATES = 15;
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

const PICK = `You pick which sections of Pakistani law answer a person's question. Reply with the numbers of the sections that help answer it, most useful first, at most 6, separated by commas. Reply 0 if none of them answer it. No other text.`;

const ANSWER = `You are QanoonBot. You explain Pakistani law to ordinary people in plain, simple words.
QanoonBot covers 13 federal laws: the Constitution, the Penal Code, the Prevention of Electronic Crimes Act, the Contract Act, the Payment of Wages Act, the Minimum Wages Ordinance, the Standing Orders Ordinance, the workplace harassment Act, the Muslim Family Laws Ordinance, the Dowry Act, the Child Marriage Restraint Act, the Right of Access to Information Act and the Islamabad Consumers Protection Act.
Answer only from the numbered sources you are given. Some sources may be the user's own document: when the question is about that document (their agreement, contract or letter), answer from it first, then add what the law says if a law source is relevant. After each sentence that relies on a source, cite it with its number in square brackets, like [1] or [2][3]. Use square brackets only for these source numbers; write section and article numbers as plain words, like section 7 or Article 25A.
If there are no sources, or they do not answer the question, say clearly that you could not find this in the laws QanoonBot covers, say what kind of law or office usually deals with it, and cite nothing. Do not guess and do not use outside knowledge.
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

// the model is told the answer language outright, so an earlier turn in another language does not carry over
const ROMAN_URDU = /\b(kya|kia|hai|hain|ki|ka|ke|ko|se|mein|nahi|nahin|aur|karna|karein|kaise|kese|kab|kahan|agar|koi|mujhe|mera|meri|saza|qanoon|tareeqa|zaroori|chahiye)\b/gi;
function answerLanguage(q) {
  const letters = q.replace(/[\s\d\p{P}]/gu, "");
  if (letters && (q.match(/[\u0600-\u06FF]/g) || []).length / letters.length > 0.3) return "Answer in Urdu, in Urdu script.";
  if ((q.match(ROMAN_URDU) || []).length >= 2) return "Answer in Roman Urdu (Urdu written in English letters).";
  return "Answer in English.";
}

async function pickSections(env, question, search, candidates) {
  const list = candidates.map((m, i) => `${i + 1}. ${m.metadata.act}, ${m.metadata.unit.toLowerCase()} ${m.metadata.section}: ${m.metadata.title}`).join("\n");
  try {
    const r = await env.AI.run(PICKER, {
      messages: [{ role: "system", content: PICK }, { role: "user", content: `Question: ${question}\nSearch query: ${search}\n\nSections:\n${list}` }],
      max_tokens: 30, temperature: 0,
    });
    const nums = String(r.response || "").match(/\d+/g) || [];
    const chosen = [...new Set(nums.map(Number).filter((n) => n >= 1 && n <= candidates.length))].map((n) => candidates[n - 1]);
    // no section number ("0", or words like "none") means none of them answer the question:
    // send the model no law sources (on the test set: 8 of 8 out-of-scope, 0 of 62 in-scope)
    if (!chosen.length) return [];
    return [...chosen, ...candidates.filter((m) => !chosen.includes(m))];
  } catch {
    return candidates; // if the picker fails, fall back to the search order
  }
}

async function ask(request, env, ctx) {
  const body = await request.json().catch(() => ({}));
  const question = String(body.question || "").trim().slice(0, 600);
  if (!question) return json({ error: "Type a question first." }, 400);
  const session = validSession(body.session);
  const scope = ["laws", "doc", "both"].includes(body.scope) ? body.scope : "laws";
  const history = (Array.isArray(body.history) ? body.history : []).slice(-2)
    .map((h) => ({ q: String(h.q || "").slice(0, 400), a: String(h.a || "").slice(0, 800) }));

  const t0 = Date.now();
  const ms = {};

  // 1. rewrite the question into an English search query; meanwhile, embed the original
  //    question and search with it, so the two steps overlap
  const prior = history.length ? `Previous question: ${history[history.length - 1].q}\n` : "";
  const rewriting = env.AI.run(LLM, {
    messages: [{ role: "system", content: REWRITE }, { role: "user", content: `${prior}Question: ${question}` }],
    max_tokens: 40, temperature: 0,
  }).then((r) => String(r.response || "").split("\n")[0].replace(/^["'\s]+|["'\s]+$/g, "")).catch(() => "");
  const ownVector = env.AI.run(EMBED, { text: [question] }).then((r) => r.data[0]);
  const lawQuery = (vector) => env.VEC.query(vector, { topK: POOL, returnMetadata: "all", filter: { kind: "law" } });
  const ownLaws = scope !== "doc" ? ownVector.then(lawQuery) : null;
  const search = (await rewriting) || question;
  ms.rewrite = Date.now() - t0;

  // 2. search with the rewritten query too and keep the best chunk of each section
  const searchVector = (await env.AI.run(EMBED, { text: [search] })).data[0];
  let laws = [];
  if (scope !== "doc") {
    const bySection = new Map();
    for (const m of (await Promise.all([ownLaws, lawQuery(searchVector)])).flatMap((r) => r.matches)) {
      const key = m.id.split(":").slice(0, 2).join(":");
      if (!bySection.has(key) || bySection.get(key).score < m.score) bySection.set(key, m);
    }
    laws = [...bySection.values()].sort((a, b) => b.score - a.score).slice(0, CANDIDATES);
    ms.search = Date.now() - t0;

    // 3. a small, fast model reads the candidate section titles and picks the ones that answer
    //    the question; on the test set this lifts "right section first" from 61% to 86%
    laws = await pickSections(env, question, search, laws);
    ms.pick = Date.now() - t0;
  }
  let own = scope !== "laws" && session ? await searchDocs(env, session, [searchVector, await ownVector], TOP_K) : [];
  // with both, PDF passages count only when they clearly match the question,
  // so a question about the law is not answered from an unrelated PDF
  if (scope === "both") own = own.filter((h) => h.score >= 0.5);
  // then the PDF gets the first three places and the laws fill the rest
  const picked = scope === "both" && own.length ? [...own.slice(0, 3), ...laws.slice(0, TOP_K - Math.min(3, own.length))] : [...own, ...laws];
  const sources = picked.slice(0, TOP_K).map(toSource);

  // 4. answer from the sources, streamed
  const messages = [{ role: "system", content: ANSWER }];
  for (const h of history) messages.push({ role: "user", content: h.q }, { role: "assistant", content: h.a });
  const sourceText = sources.length ? sources.map(sourceBlock).join("\n\n") : "None. No section of the covered laws matches this question.";
  messages.push({ role: "user", content: `Sources:\n\n${sourceText}\n\nQuestion: ${question}\n\n${answerLanguage(question)}` });
  const stream = await env.AI.run(LLM, { messages, stream: true, max_tokens: 700, temperature: 0.2 });

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  ctx.waitUntil((async () => {
    try {
      await writer.write(enc.encode(`event: sources\ndata: ${JSON.stringify({ search, sources, ms })}\n\n`));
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

// Uploaded PDFs live in KV, not Vectorize: new Vectorize writes take minutes to become searchable,
// while a PDF must be searchable the moment it is added. A PDF has at most 150 chunks, so comparing
// the question with each of them in the Worker is cheap. KV deletes every upload after 24 hours.
const TTL = UPLOAD_HOURS * 3600;

async function readDocs(env, session) {
  return JSON.parse((await env.STATE.get(`up:${session}`)) || "[]")
    .filter((d) => Date.now() - d.created < TTL * 1000);
}

function packVectors(vectors) {
  const bytes = new Uint8Array(new Float32Array(vectors.flat()).buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function unpackVectors(b64, dim) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const all = new Float32Array(bytes.buffer);
  const out = [];
  for (let i = 0; i < all.length; i += dim) out.push(all.subarray(i, i + dim));
  return out;
}

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return dot / (Math.sqrt(na * nb) || 1);
}

async function searchDocs(env, session, queryVectors, k) {
  const hits = [];
  for (const d of await readDocs(env, session)) {
    const stored = await env.STATE.get(`doc:${session}:${d.doc}`, "json");
    if (!stored) continue;
    unpackVectors(stored.vec, stored.dim).forEach((v, i) => {
      const score = Math.max(...queryVectors.map((q) => cosine(q, v)));
      hits.push({ id: `${d.doc}:${i}`, score, metadata: { kind: "upload", name: stored.name, ...stored.chunks[i] } });
    });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, k);
}

async function upload(request, env) {
  const body = await request.json().catch(() => ({}));
  const session = validSession(body.session);
  if (!session) return json({ error: "Reload the page and try again." }, 400);
  const name = String(body.name || "document.pdf").slice(0, 80);
  const pages = Number(body.pages) || null;
  const chunks = (Array.isArray(body.chunks) ? body.chunks : []).slice(0, MAX_UPLOAD_CHUNKS)
    .map((c) => ({ text: String(c.text || "").slice(0, 3000), page: Number(c.page) || 1 }))
    .filter((c) => c.text.trim().split(/\s+/).length >= 5);
  if (!chunks.length) return json({ error: "This PDF has no text that can be read. Scanned PDFs are not supported yet." }, 422);

  const docs = await readDocs(env, session);
  if (docs.length >= MAX_DOCS) return json({ error: `You can add up to ${MAX_DOCS} PDFs. Remove one first.` }, 409);

  const vectors = [];
  for (let i = 0; i < chunks.length; i += 50) {
    const { data } = await env.AI.run(EMBED, { text: chunks.slice(i, i + 50).map((c) => `${name}, page ${c.page}\n${c.text}`) });
    vectors.push(...data);
  }
  const doc = randomId(6);
  await env.STATE.put(`doc:${session}:${doc}`, JSON.stringify({ name, chunks, dim: vectors[0].length, vec: packVectors(vectors) }), { expirationTtl: TTL });
  docs.push({ doc, name, pages, created: Date.now() });
  await env.STATE.put(`up:${session}`, JSON.stringify(docs), { expirationTtl: TTL });
  return json({ doc, name, pages, chunks: chunks.length, expiresInHours: UPLOAD_HOURS });
}

async function removeUpload(request, env) {
  const body = await request.json().catch(() => ({}));
  const session = validSession(body.session);
  if (!session) return json({ error: "Reload the page and try again." }, 400);
  const docs = await readDocs(env, session);
  const left = docs.filter((d) => d.doc !== body.doc);
  await env.STATE.delete(`doc:${session}:${String(body.doc).slice(0, 12)}`);
  if (left.length) await env.STATE.put(`up:${session}`, JSON.stringify(left), { expirationTtl: TTL });
  else await env.STATE.delete(`up:${session}`);
  return json({ removed: left.length < docs.length });
}

async function listUploads(url, env) {
  const session = validSession(url.searchParams.get("session"));
  if (!session) return json({ docs: [] });
  return json({ docs: (await readDocs(env, session)).map(({ doc, name, pages }) => ({ doc, name, pages })) });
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
    res = new Response(upstream.body, { headers: { "content-type": type, "cache-control": "no-cache" } });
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
};
