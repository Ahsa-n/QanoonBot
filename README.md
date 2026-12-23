# QanoonBot

Ask questions about Pakistani law in English or Urdu and get answers that quote their sources.
You can also upload your own PDF, such as a contract, an offer letter or a tenancy agreement, and ask questions about it.

It is a retrieval-augmented generation (RAG) app that runs entirely on Cloudflare's free tier.

> QanoonBot gives general legal information, not legal advice. Always check the cited section, and see a lawyer for your own case.

## How it works

```
question (English, Urdu or Roman Urdu)
   │
   ├─► Llama 3.3 70B rewrites it as a short English legal search query
   │
   ▼
embed query + original with bge-m3  ──►  Vectorize: top law sections
                                    ──►  KV: top chunks of your PDF (if added)
   │                                           │
   └──────────────►  Llama 3.3 70B  ◄──────────┘
                     answers only from those sources, streamed,
                     cites them as [1] [2], says "not found" otherwise
```

| Part | Tool |
|---|---|
| Embeddings | Workers AI `@cf/baai/bge-m3` (1024-dim, English + Urdu) |
| Vector store | Cloudflare Vectorize (cosine) |
| LLM | Workers AI `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (query rewriting and answers) |
| API + chat page | One Cloudflare Worker |
| PDF upload | Text read in the browser with pdf.js, embedded with bge-m3 and kept in Workers KV for that visitor only; searched in the Worker by cosine similarity; deleted by KV after 24 hours |
| Web page | `web/`, served by the same Worker; mobile-first, English and Urdu (Nastaliq, right to left) |

## Documents (version 1)

13 federal laws on everyday questions, taken from the official Pakistan Code (pakistancode.gov.pk)
through the [ipfs_pakistan_laws](https://huggingface.co/datasets/endomorphosis/ipfs_pakistan_laws) snapshot of October 2026:

| Law | Topic |
|---|---|
| Constitution of Pakistan 1973 | rights, government, courts |
| Pakistan Penal Code 1860 | crimes and punishments |
| Prevention of Electronic Crimes Act 2016 (PECA) | cybercrime, harassment online |
| Contract Act 1872 | agreements, breach, guarantees |
| Payment of Wages Act 1936, Minimum Wages Ordinance 1961, Standing Orders Ordinance 1968 | wages, notice, dismissal |
| Protection against Harassment of Women at the Workplace Act 2010 | workplace harassment |
| Muslim Family Laws Ordinance 1961, Dowry and Bridal Gifts Act 1976, Child Marriage Restraint Act 1929 | marriage, divorce, dowry |
| Right of Access to Information Act 2017 | getting information from public bodies |
| Islamabad Consumers Protection Act 1995 | consumer complaints |

`scripts/build_chunks.py` splits each law at its own section headings (96% of the sections in the laws'
contents lists are found), removes page numbers and amendment footnotes, and splits long sections into
overlapping windows of 380 words. Each chunk keeps its law, section number, title and source link:
1,446 chunks in `data/chunks.jsonl`.

Provincial laws (Sindh, Punjab) are not in this snapshot and are planned for a later version.

## Plan

1. **Collect documents.** Download the official texts, clean them, and split them by section into chunks of about 300–500 words.
2. **Index.** Embed the chunks and load them into Vectorize with metadata (act, section, source link).
3. **API and chat page.** A Worker with `/ask` (retrieve, then answer with citations), `/upload` (add PDF chunks) and a mobile-friendly chat UI.
4. **Evaluation.** About 50 test questions in English and Urdu, each with the section that answers it. We measure:
   - retrieval hit rate @5 (the right section is in the top 5)
   - MRR (how high up it comes)
   - faithfulness (the answer is backed by the retrieved text, judged by an LLM)
   - refusal rate on out-of-scope questions
5. **Publish.** A results table here, the live link, then the resume.

## Index

All 1,446 chunks are embedded with bge-m3 and stored in the Vectorize index `qanoonbot` with their law,
section, title, text and source link as metadata. `worker/src/index.js` did the indexing: a cron run
fetched one part of `data/parts/` (100 chunks), embedded it in batches of 50 and upserted it.

First retrieval checks (top result):

| Question | Top match |
|---|---|
| What is the punishment for theft? | Penal Code s. 379, Punishment for theft |
| Someone posted fake things about me online, what law applies? | PECA s. 26 Spoofing, s. 20 Offences against dignity, s. 24A Cyberbullying |
| کیا مجھے مفت تعلیم کا حق ہے؟ (Urdu: do I have a right to free education?) | Constitution Art. 25A, Right to education |
| Kya shohar bina batae doosri shaadi kar sakta hai? (Roman Urdu: second marriage without telling) | misses (Penal Code hurt sections) |

Roman Urdu is the weak spot, so the API first rewrites each question into a short English search
query with the LLM, then searches with both the rewritten query and the original question.

## The app

Live at **https://qanoonbot.ahsan-28122004.workers.dev**. It works on phones and can be added to the home screen.

- Each answer is laid out like a statute book: the section a paragraph relies on sits in the margin
  (for example *s. 379, Penal Code*), and tapping it opens the exact law text with a link to Pakistan Code.
- Questions can be in English, Urdu or Roman Urdu, and the answer comes back in the same language.
- Add a PDF (an agreement, a contract, a notice) with the paperclip, or try the sample tenancy agreement,
  and ask about it alone or together with the laws.

| Endpoint | What it does |
|---|---|
| `POST /api/ask` | rewrite, search, and stream the answer (server-sent events: `sources`, then text) |
| `POST /api/upload` | add a PDF's text chunks for one visitor (up to 3 PDFs, 150 chunks each) |
| `DELETE /api/upload` | remove a PDF |
| `GET /api/uploads` | list a visitor's PDFs |

## Results

To be filled in after step 4.

| Metric | Score |
|---|---|
| Hit rate @5 | - |
| MRR | - |
| Faithfulness | - |
| Correct refusals | - |

## Limits

- Laws change. The texts are as published on the official sites when collected.
- Scanned PDFs (images of pages) are not supported yet.
- Uploads are capped at about 50 pages.
