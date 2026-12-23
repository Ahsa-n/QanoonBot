# QanoonBot

Ask questions about Pakistani law in English or Urdu and get answers that quote their sources.
You can also upload your own PDF, such as a contract, an offer letter or a tenancy agreement, and ask questions about it.

It is a retrieval-augmented generation (RAG) app that runs entirely on Cloudflare's free tier.

> QanoonBot gives general legal information, not legal advice. Always check the cited section, and see a lawyer for your own case.

## How it works

```
question (English or Urdu)
   │
   ▼
embed with bge-m3 (multilingual)  ──►  Vectorize: top law chunks (+ your PDF's chunks)
   │                                           │
   └──────────────►  Llama 3.1 8B  ◄───────────┘
                     answers only from the retrieved text,
                     cites act + section, says "not found" otherwise
```

| Part | Tool |
|---|---|
| Embeddings | Workers AI `@cf/baai/bge-m3` (1024-dim, English + Urdu) |
| Vector store | Cloudflare Vectorize (cosine) |
| LLM | Workers AI `@cf/meta/llama-3.1-8b-instruct` |
| API + chat page | One Cloudflare Worker |
| PDF upload | Text read in the browser with pdf.js, stored in a private per-visitor namespace, deleted after 24 hours |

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

Roman Urdu is the weak spot, so the API will first rewrite each question into a short English search
query with the LLM before searching.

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
