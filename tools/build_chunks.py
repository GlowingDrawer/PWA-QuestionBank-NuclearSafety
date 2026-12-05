"""Split the extracted textbook pages into study chunks using each book's table of contents.

Input : corpus/<subject>/pages.jsonl   (from extract_text.py)
Output: corpus/<subject>/chunks/<chunk_id>.md
        corpus/chunks.json             (index used by gen_questions.py)

Each chunk is one TOC leaf (节 / 法规 / 案例), split further if it is longer than
MAX_PAGES. Every chunk is tagged with the exam "track" it belongs to according to
the 2024 syllabus 试卷结构 (common = 必考, engineering = 核工程专业组, technology = 核技术专业组).
"""
from __future__ import annotations

import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SUBJECTS = ["law", "general", "practice", "case"]
SUBJECT_NAMES = {
    "law": "核安全相关法律法规",
    "general": "核安全综合知识",
    "practice": "核安全专业实务",
    "case": "核安全案例分析",
}
MAX_PAGES = 8          # split leaves longer than this
MIN_CHARS = 300        # drop chunks with almost no text (blank / figure pages)

CN_NUM = {c: i for i, c in enumerate("零一二三四五六七八九十", 0)}


def cn_to_int(s: str) -> int:
    """Convert small Chinese numerals (≤ 99) to int."""
    s = s.strip()
    if not s:
        return 0
    if s.isdigit():
        return int(s)
    if s == "十":
        return 10
    if s.startswith("十"):
        return 10 + CN_NUM.get(s[1], 0)
    if "十" in s:
        a, b = s.split("十", 1)
        return CN_NUM.get(a, 0) * 10 + (CN_NUM.get(b, 0) if b else 0)
    return CN_NUM.get(s, 0)


def load_pages(subject: str) -> list[str]:
    pages = []
    with open(ROOT / "corpus" / subject / "pages.jsonl", encoding="utf-8") as f:
        for line in f:
            pages.append(json.loads(line)["text"])
    return pages  # index 0 == pdf page 1


PAGE_REF = re.compile(r"^/\s*(\d+)\s*$")
HEADER_NOISE = re.compile(r"^(目\s*录.*|[ivx]+\s+核安全.*|.*（\s*2024\s*年版）\s*$)$")


def parse_toc(pages: list[str]) -> list[dict]:
    """Return [{title, book_page}] from the TOC pages near the front of the book."""
    entries: list[dict] = []
    for text in pages[:30]:
        lines = [l.strip() for l in text.splitlines() if l.strip()]
        if sum(1 for l in lines if PAGE_REF.match(l)) < 3:
            continue
        buf: list[str] = []
        for l in lines:
            m = PAGE_REF.match(l)
            if m:
                title = " ".join(buf).strip()
                buf = []
                if title:
                    entries.append({"title": re.sub(r"\s+", " ", title), "book_page": int(m.group(1))})
            elif HEADER_NOISE.match(l):
                continue
            else:
                buf.append(l)
    return entries


def norm(s: str) -> str:
    return re.sub(r"[\s　·．.、，,（）()《》“”\"'【】]", "", s)


def detect_offset(pages: list[str], entries: list[dict]) -> int:
    """pdf_index = book_page + offset - 1. Pick the offset where TOC titles match page text best."""
    best, best_score = 0, -1
    for off in range(0, 40):
        score = 0
        for e in entries:
            idx = e["book_page"] + off - 1
            if 0 <= idx < len(pages):
                key = norm(e["title"])[-8:]
                if key and key in norm(pages[idx]):
                    score += 1
        if score > best_score:
            best, best_score = off, score
    print(f"  offset={best} (matched {best_score}/{len(entries)} TOC titles)")
    return best


def is_level1(title: str) -> bool:
    return bool(re.match(r"^第.{1,3}(部分|章)", title))


def is_group(title: str) -> bool:
    """Second-level groupings: 【xx系列】 in the law book, 一、xx案例 in the case book."""
    return title.startswith("【") or bool(re.match(r"^[一二三四五六七八九十]+、", title))


# ---------------------------------------------------------------- track mapping
def track_for(subject: str, part: str, group: str, title: str, law_idx: dict) -> str:
    """Map a chunk to 必考(common) / 核工程(engineering) / 核技术(technology) per 2024 试卷结构."""
    if subject in ("general", "practice"):
        m = re.match(r"^第(.{1,3})章", part)
        ch = cn_to_int(m.group(1)) if m else 0
        if subject == "general":
            if ch in (1, 5, 7, 8, 9, 10):
                return "common"
            if ch in (2, 3, 4):
                return "engineering"
            if ch == 6:
                return "technology"
        else:
            if ch in (1, 7, 11, 12, 13, 14):
                return "common"
            if ch in (2, 3, 4, 5, 6, 8, 9):
                return "engineering"
            if ch == 10:
                return "technology"
        return "common"
    if subject == "law":
        if part.startswith("第一部分") or part.startswith("第二部分"):
            return "common"
        if part.startswith("第三部分"):
            if any(k in group for k in ("放射性废物管理", "放射性物品运输")):
                return "common"
            if "放射性同位素和射线装置" in group:
                return "technology"
            return "engineering"
        if part.startswith("第四部分"):
            n = law_idx.get(title, 0)
            if n in (3, 4, 8, 9, 10, 12):
                return "common"
            if n in (1, 2, 5):
                return "engineering"
            if n in (6, 7, 11):
                return "technology"
            return "common"
        if part.startswith("第五部分"):
            n = law_idx.get(title, 0)
            return "common" if n in (2, 3, 4) else "engineering"
        return "common"
    if subject == "case":
        if "核技术应用" in group or "核技术" in title:
            return "technology"
        if not group and re.search(r"放射源|射线机|X 射线|电子束|测井|辐照|镭源|Co 源|EPS|γ 辐射源|Cs 源|Ra 放射源|³²P|KCl", title):
            return "technology"
        return "engineering"
    return "common"


def build(subject: str) -> list[dict]:
    print(f"[{subject}]")
    pages = load_pages(subject)
    entries = parse_toc(pages)
    if not entries:
        sys.exit(f"no TOC found for {subject}")
    off = detect_offset(pages, entries)

    # numbering of documents inside law 第四/第五部分 (for track mapping)
    law_idx: dict[str, int] = {}
    part = group = ""
    counter = 0
    for e in entries:
        t = e["title"]
        if is_level1(t):
            part, counter = t, 0
            continue
        if part.startswith("第四部分") or part.startswith("第五部分"):
            counter += 1
            law_idx[t] = counter

    # stop before references / appendix (the appendix syllabus is handled separately)
    stop_titles = ("参考文献", "附录")
    leaves = []
    part = group = ""
    for i, e in enumerate(entries):
        t = e["title"]
        if t.startswith(stop_titles):
            break
        nxt = entries[i + 1]["book_page"] if i + 1 < len(entries) else e["book_page"] + 1
        if is_level1(t):
            part, group = t, ""
            continue
        if is_group(t) and subject in ("law", "case"):
            group = t
            # the group itself may carry text until the first child (rare) - skip
            continue
        start = e["book_page"]
        end = max(start, nxt - 1)
        leaves.append({"part": part, "group": group, "title": t, "start": start, "end": end})

    out_dir = ROOT / "corpus" / subject / "chunks"
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("*.md"):
        old.unlink()

    chunks = []
    n = 0
    for leaf in leaves:
        spans = []
        s = leaf["start"]
        while s <= leaf["end"]:
            e = min(leaf["end"], s + MAX_PAGES - 1)
            spans.append((s, e))
            s = e + 1
        # fold a short tail (≤2 pages) into the previous span
        if len(spans) > 1 and spans[-1][1] - spans[-1][0] < 2:
            tail = spans.pop()
            spans[-1] = (spans[-1][0], tail[1])
        for k, (s, e) in enumerate(spans):
            body_parts = []
            for bp in range(s, e + 1):
                idx = bp + off - 1
                if 0 <= idx < len(pages) and pages[idx].strip():
                    body_parts.append(f"[第{bp}页]\n{pages[idx].strip()}")
            body = "\n\n".join(body_parts)
            if len(body) < MIN_CHARS:
                continue
            n += 1
            cid = f"{subject}-{n:03d}"
            title = leaf["title"] + (f"（{k + 1}/{len(spans)}）" if len(spans) > 1 else "")
            track = track_for(subject, leaf["part"], leaf["group"], leaf["title"], law_idx)
            meta = {
                "id": cid,
                "subject": subject,
                "subject_name": SUBJECT_NAMES[subject],
                "part": leaf["part"],
                "group": leaf["group"],
                "section": title,
                "pages": [s, e],
                "track": track,
                "chars": len(body),
                "file": f"corpus/{subject}/chunks/{cid}.md",
            }
            header = (
                f"# {SUBJECT_NAMES[subject]} / {leaf['part']}"
                + (f" / {leaf['group']}" if leaf["group"] else "")
                + f" / {title}\n教材页码：{s}-{e}\n\n"
            )
            (ROOT / meta["file"]).write_text(header + body, encoding="utf-8")
            chunks.append(meta)
    total = sum(c["chars"] for c in chunks)
    print(f"  {len(leaves)} TOC leaves -> {len(chunks)} chunks, {total:,} chars")
    return chunks


def main() -> None:
    all_chunks = []
    for s in SUBJECTS:
        all_chunks.extend(build(s))
    (ROOT / "corpus" / "chunks.json").write_text(
        json.dumps(all_chunks, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    print(f"total chunks: {len(all_chunks)} -> corpus/chunks.json")


if __name__ == "__main__":
    main()
