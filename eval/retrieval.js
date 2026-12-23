// Retrieval evaluation for QanoonBot.
// For each test question it runs one retrieval setup and records where the first gold section lands
// in the six sections that would be given to the LLM. Reports hit@1, hit@3, hit@6 and MRR.
//
// `cf(method, path, body)` calls the Cloudflare API for your account (Workers AI and Vectorize),
// for example with fetch and an API token. `rewrites` maps question id to its search query.

const EMBED = "@cf/baai/bge-m3";
const RERANK = "@cf/baai/bge-reranker-base";

export async function retrieve(cf, accountId, { query, question }, { rerank, pool = 20, keep = 6 }) {
  const { data } = (await cf("POST", `/accounts/${accountId}/ai/run/${EMBED}`, { text: [query, question] })).result;
  const lists = await Promise.all(data.map((vector) =>
    cf("POST", `/accounts/${accountId}/vectorize/v2/indexes/qanoonbot/query`, {
      vector, topK: rerank ? pool : keep, returnMetadata: rerank ? "all" : "none", filter: { kind: "law" },
    }).then((r) => r.result.matches)));
  const best = new Map();
  for (const m of lists.flat()) if (!best.has(m.id) || best.get(m.id).score < m.score) best.set(m.id, m);
  let ranked = [...best.values()].sort((a, b) => b.score - a.score);
  if (rerank) {
    const contexts = ranked.map((m) => ({ text: `${m.metadata.act}, ${m.metadata.unit} ${m.metadata.section}: ${m.metadata.title}. ${m.metadata.text}` }));
    const { response } = (await cf("POST", `/accounts/${accountId}/ai/run/${RERANK}`, { query, contexts })).result;
    ranked = response.sort((a, b) => b.score - a.score).map((r) => ({ ...ranked[r.id], score: r.score }));
  }
  return ranked.slice(0, keep);
}

export function score(cases, ranked) {
  const rows = cases.filter((c) => c.gold.length).map((c) => {
    const sections = [...new Set(ranked[c.id].map((m) => m.id.split(":").slice(0, 2).join(":")))];
    return { id: c.id, lang: c.lang, rank: sections.findIndex((s) => c.gold.includes(s)) + 1 };
  });
  const hit = (n) => rows.filter((r) => r.rank > 0 && r.rank <= n).length / rows.length;
  const mrr = rows.reduce((s, r) => s + (r.rank ? 1 / r.rank : 0), 0) / rows.length;
  return { n: rows.length, hit1: hit(1), hit3: hit(3), hit6: hit(6), mrr, rows };
}
