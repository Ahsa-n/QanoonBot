// QanoonBot Worker, step 2: index the law chunks into Vectorize.
// Each cron run embeds one part of data/parts (100 chunks) and records progress in KV.

const DATA = "https://raw.githubusercontent.com/Ahsa-n/QanoonBot/main/data/parts/";
const EMBED_MODEL = "@cf/baai/bge-m3";
const BATCH = 50;

export function embedText(r) {
  return `${r.act}, ${r.unit} ${r.section}: ${r.title}\n${r.text}`;
}

async function indexNextPart(env) {
  const manifest = await (await fetch(DATA + "manifest.json", { cf: { cacheTtl: 60 } })).json();
  const next = Number((await env.STATE.get("index:next")) || 0);
  if (next >= manifest.parts) return { done: true, parts: manifest.parts };

  const name = `part-${String(next).padStart(2, "0")}.jsonl`;
  const res = await fetch(DATA + name, { cf: { cacheTtl: 60 } });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const rows = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));

  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    const { data } = await env.AI.run(EMBED_MODEL, { text: batch.map(embedText) });
    await env.VEC.upsert(batch.map((r, j) => ({
      id: r.id,
      values: data[j],
      metadata: { kind: "law", act: r.act, unit: r.unit, section: r.section, title: r.title, text: r.text, url: r.source_url },
    })));
  }
  await env.STATE.put("index:next", String(next + 1));
  return { part: next, chunks: rows.length, of: manifest.parts };
}

export default {
  async scheduled(event, env, ctx) {
    try {
      const r = await indexNextPart(env);
      await env.STATE.put("index:last", JSON.stringify({ at: new Date().toISOString(), ...r }));
    } catch (e) {
      await env.STATE.put("index:last", JSON.stringify({ at: new Date().toISOString(), error: String(e) }));
    }
  },

  async fetch(request, env) {
    const last = await env.STATE.get("index:last");
    return Response.json({ app: "QanoonBot", status: "indexing", last: last && JSON.parse(last) });
  },
};
