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

Federal laws and Sindh laws on everyday topics:

- Constitution of Pakistan 1973, with a focus on fundamental rights
- Prevention of Electronic Crimes Act 2016
- Protection against Harassment of Women at the Workplace Act 2010
- Right of Access to Information Act 2017
- Sindh Consumer Protection Act 2014
- Sindh labour laws: terms of employment and minimum wages

Each chunk keeps its act, chapter and section number, so answers can cite them.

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
