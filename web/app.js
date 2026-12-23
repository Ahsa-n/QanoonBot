const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/";
const MAX_PAGES = 50;
const MAX_MB = 15;
const SAMPLE = "sample-tenancy-agreement.pdf";

// short names for the margin notes
const SHORT = {
  const: "Constitution", ppc: "Penal Code", peca: "PECA", contract: "Contract Act", wages: "Wages Act",
  minwage: "Minimum Wages", standing: "Standing Orders", harass: "Harassment Act", rti: "Information Act",
  consumer: "Consumer Act", mflo: "Family Laws", dowry: "Dowry Act", childmarriage: "Child Marriage Act",
};

const $ = (s, el = document) => el.querySelector(s);
const thread = $("#thread");
const intro = $("#intro");
const form = $("#ask");
const input = $("#q");
const send = $("#send");
const newChat = $("#newChat");

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const randomId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
const session = store.get("qb-session") || randomId();
store.set("qb-session", session);

const DEBUG = new URLSearchParams(location.search).has("debug");
let history = [];
let busy = false;
let scope = "both";
let docs = [];

const isUrdu = (t) => {
  const letters = t.replace(/[\s\d\p{P}]/gu, "");
  return letters.length > 0 && (letters.match(/[\u0600-\u06FF]/g) || []).length / letters.length > 0.3;
};
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function label(s) {
  if (s.kind === "upload") return { top: `p. ${s.page}`, bottom: "Your PDF" };
  return { top: `${s.unit === "Article" ? "Art." : "s."} ${s.section}`, bottom: SHORT[s.code] || s.act };
}

function sourceTitle(s) {
  if (s.kind === "upload") return `<b>${esc(s.name)}</b>, page ${s.page}`;
  return `<b>${esc(s.act)}</b>, ${s.unit.toLowerCase()} ${esc(s.section)}: ${esc(s.title)}`;
}

// --- rendering an answer -------------------------------------------------

// sources arrive in search order; show the cited ones as 1, 2, 3 in the order the answer uses them
function numbering(text, sources) {
  const order = [];
  for (const m of text.matchAll(/\[(\d{1,2})\]/g)) {
    const n = Number(m[1]);
    if (sources[n - 1] && !order.includes(n)) order.push(n);
  }
  return new Map(order.map((n, i) => [n, i + 1]));
}

function inline(text, turnId, nums) {
  return esc(text.replace(/\s*\[\s*\]/g, "").replace(/\s+(?=\[\d{1,2}\])/g, ""))
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[(\d{1,2})\]/g, (all, n) => {
      const shown = nums.get(Number(n));
      return shown ? `<button type="button" class="cite" data-turn="${turnId}" data-n="${shown}" aria-label="Source ${shown}">${shown}</button>` : ` ${n}`;
    });
}

function renderAnswer(el, text, sources, turnId, streaming) {
  const blocks = text.trim().split(/\n\s*\n/).filter(Boolean);
  const nums = numbering(text, sources);
  let previous = [];
  el.innerHTML = blocks.map((block, i) => {
    const cited = [...new Set([...block.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])))]
      .filter((n) => sources[n - 1]);
    const fresh = cited.filter((n) => !previous.includes(n));
    previous = cited;
    const notes = fresh.map((n) => {
      const l = label(sources[n - 1]);
      return `<button type="button" data-turn="${turnId}" data-n="${nums.get(n)}"><b>${esc(l.top)}</b>${esc(l.bottom)}</button>`;
    }).join("");
    const lines = block.split("\n");
    const listy = lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l));
    let body;
    if (listy) {
      const tag = /^\s*\d/.test(lines[0]) ? "ol" : "ul";
      body = `<${tag}>${lines.map((l) => `<li>${inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ""), turnId, nums)}</li>`).join("")}</${tag}>`;
    } else {
      body = `<p>${inline(lines.join(" "), turnId, nums)}</p>`;
    }
    const caret = streaming && i === blocks.length - 1 ? '<span class="caret" aria-hidden="true"></span>' : "";
    return `<div class="para${isUrdu(block) ? " ur" : ""}"><div class="note">${notes}</div><div class="body" dir="auto">${body.replace(/(<\/(p|li)>)(?!.*<\/(p|li)>)/s, `${caret}$1`)}</div></div>`;
  }).join("");
}

function renderSources(el, text, sources, turnId) {
  const nums = numbering(text, sources);
  const shown = nums.size ? [...nums.keys()] : sources.slice(0, 3).map((_, i) => i + 1);
  if (!shown.length) return;
  el.innerHTML = `<h2>${nums.size ? "Sources" : "Related sections"}</h2>` + shown.map((n, i) => {
    const s = sources[n - 1];
    const link = s.kind === "law" && s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">Read the full law on Pakistan Code</a>` : "";
    return `<details class="src" id="src-${turnId}-${i + 1}"><summary><span class="n">${i + 1}</span><span class="t">${sourceTitle(s)}</span></summary><div class="law" dir="auto">${esc(lawText(s.text))}</div>${link}</details>`;
  }).join("");
}

function lawText(t) {
  return t.replace(/([.;:⸺—-])\s*(\((?:\d+[A-Z]?|[a-z]{1,4})\))\s/g, "$1\n$2 ");
}

function openSource(turnId, n) {
  const d = document.getElementById(`src-${turnId}-${n}`);
  if (!d) return;
  d.open = true;
  d.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  d.classList.remove("flash");
  void d.offsetWidth;
  d.classList.add("flash");
}

thread.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-n]");
  if (b) openSource(b.dataset.turn, b.dataset.n);
  const retry = e.target.closest("button[data-retry]");
  if (retry) { retry.closest(".turn").remove(); askQuestion(retry.dataset.retry); }
});

// --- asking ---------------------------------------------------------------

function nearBottom() {
  return window.innerHeight + window.scrollY > document.body.scrollHeight - 160;
}

async function askQuestion(question) {
  question = question.trim();
  if (!question || busy) return;
  busy = true;
  updateSend();
  intro.hidden = true;
  newChat.hidden = false;

  const turnId = Math.random().toString(36).slice(2, 8);
  const turn = document.createElement("article");
  turn.className = "turn";
  turn.innerHTML = `<h2 class="question${isUrdu(question) ? " ur" : ""}" dir="auto"></h2><p class="status">Searching the laws</p><div class="answer"></div><div class="sources"></div>`;
  $(".question", turn).textContent = question;
  thread.append(turn);
  turn.scrollIntoView({ behavior: "smooth", block: "start" });

  const status = $(".status", turn);
  const answerEl = $(".answer", turn);
  let sources = [];
  let text = "";
  let frame = 0;
  const started = performance.now();
  let timings = null;
  let firstWord = 0;
  const paint = () => {
    frame = 0;
    const stick = nearBottom();
    renderAnswer(answerEl, text, sources, turnId, true);
    if (stick) window.scrollTo({ top: document.body.scrollHeight });
  };

  try {
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question, session, scope: docs.length ? scope : "laws", history }),
    });
    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || "QanoonBot could not answer just now.");
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      let cut;
      while ((cut = buffer.indexOf("\n\n")) >= 0) {
        const raw = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        let event = "message";
        let data = "";
        for (const line of raw.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data += line.slice(5).trim();
        }
        if (!data || data === "[DONE]") continue;
        const obj = JSON.parse(data);
        if (event === "sources") {
          sources = obj.sources || [];
          timings = obj;
          status.textContent = sources.length ? `Reading ${sources.length} sections` : "Writing the answer";
        } else if (event === "error") {
          throw new Error("The answer stopped partway.");
        } else if (typeof obj.response === "string") {
          if (!text) { status.remove(); firstWord = performance.now() - started; }
          text += obj.response;
          if (!frame) frame = requestAnimationFrame(paint);
        }
      }
    }
    if (frame) cancelAnimationFrame(frame);
    if (!text) throw new Error("QanoonBot returned an empty answer.");
    renderAnswer(answerEl, text, sources, turnId, false);
    renderSources($(".sources", turn), text, sources, turnId);
    history = [...history, { q: question, a: text }].slice(-2);
    if (DEBUG && timings) {
      const p = document.createElement("p");
      p.className = "debug";
      p.textContent = `rewrite ${timings.ms.rewrite} ms · search ${timings.ms.search ?? "-"} ms · pick ${timings.ms.pick ?? "-"} ms (server) · first word ${Math.round(firstWord)} ms · done ${Math.round(performance.now() - started)} ms (browser) · query: ${timings.search}`;
      turn.append(p);
    }
  } catch (e) {
    status.remove();
    const msg = e instanceof TypeError ? "Can't reach QanoonBot. Check your connection." : e.message;
    const p = document.createElement("p");
    p.className = "error";
    p.innerHTML = `${esc(msg)} <button type="button" class="quiet" data-retry="${esc(question)}">Try again</button>`;
    turn.append(p);
  } finally {
    busy = false;
    updateSend();
  }
}

function updateSend() {
  send.disabled = busy || !input.value.trim();
}

function grow() {
  input.style.height = "auto";
  input.style.height = `${input.scrollHeight}px`;
  input.style.overflowY = input.scrollHeight > input.clientHeight + 2 ? "auto" : "hidden";
}

input.addEventListener("input", () => { grow(); updateSend(); });
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
});
form.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = input.value;
  if (!q.trim() || busy) return;
  input.value = "";
  grow();
  askQuestion(q);
});
intro.addEventListener("click", (e) => {
  const b = e.target.closest(".examples button");
  if (b) askQuestion(b.textContent);
});
newChat.addEventListener("click", () => {
  if (busy) return;
  history = [];
  thread.innerHTML = "";
  intro.hidden = false;
  newChat.hidden = true;
  window.scrollTo({ top: 0 });
  input.focus();
});

// --- PDFs ------------------------------------------------------------------

const docsBar = $("#docs");
const files = $("#files");
const X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

function setScope(next) {
  scope = next;
  for (const b of docsBar.querySelectorAll("[data-scope]")) b.setAttribute("aria-checked", String(b.dataset.scope === scope));
}
docsBar.addEventListener("click", (e) => {
  const b = e.target.closest("[data-scope]");
  if (b) setScope(b.dataset.scope);
});

function renderDocs() {
  docsBar.hidden = !files.children.length;
  $(".scope", docsBar).hidden = !docs.length;
}

function fileChip(name, note, cls = "") {
  const chip = document.createElement("div");
  chip.className = `file ${cls}`;
  chip.innerHTML = `<span></span><small></small><button type="button" aria-label="Remove">${X}</button>`;
  $("span", chip).textContent = name;
  $("small", chip).textContent = note;
  files.append(chip);
  renderDocs();
  return chip;
}

function addDocChip(d) {
  const chip = fileChip(d.name, d.pages ? `${d.pages} ${d.pages === 1 ? "page" : "pages"}` : "");
  $("button", chip).addEventListener("click", async () => {
    chip.remove();
    docs = docs.filter((x) => x.doc !== d.doc);
    renderDocs();
    await fetch("/api/upload", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ session, doc: d.doc }) }).catch(() => {});
  });
}

async function readPdf(file) {
  const pdfjs = await import(`${PDFJS}pdf.min.mjs`);
  pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}pdf.worker.min.mjs`;
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = Math.min(pdf.numPages, MAX_PAGES);
  const chunks = [];
  for (let p = 1; p <= pages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    const words = content.items.map((it) => it.str + (it.hasEOL ? "\n" : " ")).join("").split(/\s+/).filter(Boolean);
    for (let i = 0; i < words.length; i += 200) chunks.push({ page: p, text: words.slice(Math.max(0, i - 30), i + 220).join(" ") });
  }
  return { pages, total: pdf.numPages, chunks };
}

$("#pdf").addEventListener("change", (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) addPdf(file);
});

$("#sample").addEventListener("click", async (e) => {
  e.preventDefault();
  if (docs.some((d) => d.name === SAMPLE)) return input.focus();
  const res = await fetch(`/${SAMPLE}`);
  addPdf(new File([await res.blob()], SAMPLE, { type: "application/pdf" }), "What is the notice period for leaving the house?");
});

async function addPdf(file, suggestion) {
  if (docs.length >= 3) { fileChip(file.name, "Remove a PDF first (3 at most)", "failed"); return; }
  const chip = fileChip(file.name, "Reading", "busy");
  const fail = (msg) => {
    chip.className = "file failed";
    $("small", chip).textContent = msg;
    $("button", chip).onclick = () => { chip.remove(); renderDocs(); };
  };
  $("button", chip).onclick = () => { chip.remove(); renderDocs(); };
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return fail("Only PDF files work");
  if (file.size > MAX_MB * 1024 * 1024) return fail(`Over ${MAX_MB} MB`);
  try {
    const { pages, total, chunks } = await readPdf(file);
    if (!chunks.length) return fail("No readable text (scanned PDF)");
    $("small", chip).textContent = "Adding";
    const res = await fetch("/api/upload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ session, name: file.name, pages, chunks }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return fail(out.error || "Could not add it");
    chip.remove();
    const d = { doc: out.doc, name: out.name, pages: total > pages ? `${pages} of ${total}` : pages };
    docs.push(d);
    addDocChip(d);
    setScope("both");
    input.placeholder = "Ask about your PDF or the law";
    if (suggestion && !input.value) { input.value = suggestion; grow(); updateSend(); }
    input.focus();
  } catch {
    fail("Could not read this PDF");
  }
}

// uploads from earlier in the day
fetch(`/api/uploads?session=${session}`).then((r) => r.json()).then((out) => {
  for (const d of out.docs || []) { docs.push(d); addDocChip(d); }
  if (docs.length) input.placeholder = "Ask about your PDF or the law";
}).catch(() => {});

updateSend();
