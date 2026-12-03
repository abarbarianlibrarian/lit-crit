"""Extract the judges' notes (Critical Notes) from each released scoring guide into essay-notes.json, for the
test generator's printed key (build.py testgen_data). Run after adding a season's guides: python3 scoring-guides/extract_notes.py
Needs pdftotext (poppler-utils). Uses site/ (a local build) and backup/ for its word list, when present.
{ "<test slug>": {"title": ..., "intro": ..., "concepts": [...], "notes": [paragraph, ...]} }"""
import json, re, subprocess, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent
SG = HERE
# Known words: every unbroken word in the guides and in the site's questions, poems and definitions.
VOCAB = set()
for pdf in SG.glob("*-scoring-guide.pdf"):
    VOCAB.update(re.findall(r"(?<![-\w])[a-z]{3,}(?![-\w])", subprocess.run(["pdftotext", str(pdf), "-"], capture_output=True, text=True).stdout))
for extra in [HERE.parent / "site/assets/data/qbank.json", HERE.parent / "backup/terms.json", HERE.parent / "backup/works.json"]:
    if extra.exists():
        VOCAB.update(re.findall(r"[a-z]{3,}", extra.read_text(encoding="utf-8")))
VOCAB = {w for w in VOCAB} | {re.sub(r"(s|es|ed|ing|ly)$", "", w) for w in VOCAB}
out = {}
for pdf in sorted(SG.glob("*-scoring-guide.pdf")):
    slug = pdf.name.replace("-scoring-guide.pdf", "")
    txt = subprocess.run(["pdftotext", "-layout", str(pdf), "-"], capture_output=True, text=True).stdout
    lines = [l.rstrip() for l in txt.replace("\f", "\n").split("\n")]
    try:
        i = next(k for k, l in enumerate(lines) if "Critical Notes on" in l)
    except StopIteration:
        print("NO NOTES", slug); continue
    title = lines[i].split("Critical Notes on", 1)[1]
    k = i + 1
    # a title may wrap onto further centered lines, up to the "Literary concepts ..." sentence
    while k < len(lines) and not re.search(r"MIGHT|Literary concepts", lines[k]):
        if lines[k].strip(): title += " " + lines[k]
        k += 1
    title = re.sub(r"\s+", " ", title).strip()
    intro = []
    def ind(l): return len(l) - len(l.lstrip())
    while k < len(lines):
        l = lines[k]
        if l.strip():
            if intro and ind(l) >= 8: break           # the indented concept list has begun
            intro.append(l.strip())
            if re.search(r"\binclude[s:]?\s*$", l): k += 1; break
        elif intro:
            nxt = next((x for x in lines[k + 1:] if x.strip()), "")
            if ind(nxt) >= 8: k += 1; break
        k += 1
    intro = re.sub(r"\s+", " ", " ".join(intro)).strip()
    # concept list: indented lines of short items, one or two columns
    cols = [[], []]
    while k < len(lines):
        l = lines[k]
        if not l.strip(): k += 1; continue
        segs = [s.strip() for s in re.split(r"\s{3,}", l.strip()) if s.strip()]
        if ind(l) >= 8:
            for c, sg in enumerate(segs[:2]):
                prev = cols[c][-1] if cols[c] else ""
                if prev and not re.search(r"(,|\band|\.)$", prev): cols[c][-1] = prev + " " + sg   # a wrapped item
                else: cols[c].append(sg)
            k += 1; continue
        break
    concepts = [re.sub(r"(,| and|\.)$", "", re.sub(r",? and$", "", s)).strip() for s in cols[0] + cols[1]]
    concepts = [c for c in concepts if len(c) > 1]
    # paragraphs
    body = "\n".join(lines[k:])
    paras = []
    for blk in re.split(r"\n\s*\n", body):
        ls = [x.strip() for x in blk.split("\n") if x.strip() and not re.fullmatch(r"\d+|Page \d+.*|_+", x.strip())]
        if not ls: continue
        t = ""
        for x in ls:
            if re.search(r"[a-z]-$", t) and re.match(r"[a-z]", x):
                # a word split at the line end: rejoin it if the whole word is known, else keep the hyphen
                whole = re.search(r"([a-z]+)-$", t).group(1) + re.match(r"[a-z]+", x).group(0)
                first = re.search(r"([a-z]+)-$", t).group(1)
                keep = first in {"self", "well", "all", "non", "half", "ever", "near", "once", "twenty", "thirty", "forty", "fifty"}
                t = t[:-1] + x if not keep and (re.sub(r"(s|es|ed|ing|ly)$", "", whole) in VOCAB or whole in VOCAB) else t + x
            else:
                t = (t + " " + x) if t else x
        paras.append(re.sub(r"\s+", " ", t).strip())
    out[slug] = {"title": title, "intro": intro, "concepts": concepts, "notes": paras}
json.dump(out, open(SG / "essay-notes.json", "w"), ensure_ascii=False, indent=1)
for s, v in out.items():
    print(s, "| concepts", len(v["concepts"]), "| paras", len(v["notes"]), "| words", sum(len(p.split()) for p in v["notes"]), "|", v["title"][:50])
