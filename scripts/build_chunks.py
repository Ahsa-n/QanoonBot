"""Split the official Pakistan Code texts into section-level chunks for retrieval.

Input: data/raw/laws.parquet from the Hugging Face dataset endomorphosis/ipfs_pakistan_laws
(a snapshot of pakistancode.gov.pk). Output: data/chunks.jsonl.
"""
import json
import re
import sys
from pathlib import Path

import pandas as pd

from acts import ACTS

ROOT = Path(__file__).resolve().parents[1]
MAX_WORDS, OVERLAP = 380, 60

# "25. Equality of citizens.__ (1) All ..." / "379. Punishment for theft. Whoever ..." / "1[25A. Right to education.__"
# and "1500.\n Punishment for defamation." (footnote 1 printed against section 500, title on the next line)
HEAD = re.compile(
    r"^[ \t\x0c]*(?:(?:\d{1,2}\[)+|\[|\d??)(?P<num>\d{1,3}[A-Z]{0,3})\.[ \t]*(?:\n[ \t]*)?"
    r"(?P<title>(?:\d{1,2}\[)?[A-Z“\"‘][^\n]{1,160}?(?:\n[ \t]*[^\n\s][^\n]{0,120}?)?)"
    r"(?:\.?\s*(?:_{2}|[–—―⸺⸻‒]|-(?=\s))|\.[ \t]+(?=[\(A-Z\d\"'\[“‘])|\.[ \t]*\n[ \t]*(?=[A-Z\(“‘])|;[ \t]+(?=Whoever))",
    re.M,
)
FOOTNOTE_LINE = re.compile(
    r"^[ \t\x0c]*(?:\d{1,3}|Page \d+(?: of \d+)?)[ \t]*$"
    r"|^[ \t\x0c]*\d{0,3}[ \t]*(?:Subs|Ins|Added|Omitted|Rep|Renumbered|Inserted|Substituted|Amended)[.,][^\n]*$",
    re.M,
)


def clean(text: str) -> str:
    text = FOOTNOTE_LINE.sub("", text)
    text = re.sub(r"\d{1,2}\[", "", text)          # amendment markers like 1[...]
    text = re.sub(r"\[\*+\]|[\[\]]", "", text)
    text = re.sub(r"[ \t\x0c]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n", text)
    return text.strip()


def key(num: str):
    n = re.match(r"\d+", num).group()
    return int(n), num[len(n):]


def sections(full: str):
    heads = list(HEAD.finditer(full))
    keys = [key(m["num"]) for m in heads]
    # keep the longest run of headings whose numbers keep rising (1, 2, 2A, 3, ...):
    # stray numbered lines in the text, the contents list and the schedules drop out
    best, prev = [1] * len(heads), [-1] * len(heads)
    for i in range(len(heads)):
        for j in range(i):
            if keys[j] < keys[i] and keys[i][0] - keys[j][0] <= 60 and best[j] + 1 > best[i]:
                best[i], prev[i] = best[j] + 1, j
    kept, i = [], max(range(len(heads)), key=best.__getitem__) if heads else -1
    while i >= 0:
        kept.append(heads[i])
        i = prev[i]
    kept.reverse()
    for a, b in zip(kept, kept[1:] + [None]):
        body = full[a.start(): b.start() if b else len(full)]
        yield a["num"], re.sub(r"\s+", " ", re.sub(r"\d{1,2}\[|[\]“”]", "", a["title"])).strip(" .,;_–—-“”\""), clean(body)


def windows(words):
    if len(words) <= MAX_WORDS:
        yield words
        return
    step = MAX_WORDS - OVERLAP
    for i in range(0, len(words) - OVERLAP, step):
        yield words[i: i + MAX_WORDS]


PART_SIZE = 100


def write_parts(rows, folder: Path):
    # small files so the indexing worker can fetch and embed one part per run
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob("part-*.jsonl"):
        old.unlink()
    n = 0
    for n, i in enumerate(range(0, len(rows), PART_SIZE)):
        with (folder / f"part-{n:02d}.jsonl").open("w", encoding="utf-8") as f:
            for r in rows[i: i + PART_SIZE]:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
    (folder / "manifest.json").write_text(json.dumps({"parts": n + 1, "chunks": len(rows)}) + "\n")


def main(src: Path, out: Path):
    laws = pd.read_parquet(src)
    rows, report = [], []
    for title, (code, short, unit) in ACTS.items():
        law = laws[laws.title == title]
        if law.empty:
            sys.exit(f"missing in dataset: {title}")
        law = law.iloc[0]
        secs = list(sections(law.text))
        report.append((short, len(secs), int(law.article_count)))
        for num, sec_title, body in secs:
            words = body.split()
            if len(words) < 6:
                continue
            for part, w in enumerate(windows(words)):
                rows.append(dict(
                    id=f"{code}:{num}:{part}", act=short, unit=unit, section=num, title=sec_title,
                    text=" ".join(w), source_url=law.source_url,
                ))
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    write_parts(rows, out.parent / "parts")
    for short, found, listed in report:
        print(f"{short[:60]:60} sections found {found:4} (dataset lists {listed})")
    print(f"{len(rows)} chunks -> {out}")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data/raw/laws.parquet", ROOT / "data/chunks.jsonl")
