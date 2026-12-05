"""Merge generated questions into the app's question bank.

Input : corpus/chunks.json, questions/raw/*.json, pipeline/seed_official.json
Output: app/data/index.json, app/data/<subject>.json
        dist/核安全题库.html   (single self-contained file, works offline without a server)
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
import sys

from qbank_lib import RAW_DIR, ROOT, SUBJECT_NAMES, load_chunks, validate

APP = ROOT / "app"
DATA = APP / "data"
DIST = ROOT / "dist"


def norm_stem(s: str) -> str:
    return re.sub(r"[\s（）()。，,、：:；;“”\"'《》]", "", s)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    chunks = {c["id"]: c for c in load_chunks()}
    seed = json.loads((ROOT / "pipeline" / "seed_official.json").read_text(encoding="utf-8"))
    DATA.mkdir(parents=True, exist_ok=True)

    index = {"built_at": dt.datetime.now().isoformat(timespec="seconds"), "subjects": []}
    bank_all = {}
    for subject, name in SUBJECT_NAMES.items():
        questions: list[dict] = []
        seen: set[str] = set()
        chapters = []

        # official sample questions first
        if seed.get(subject):
            ch_id = f"{subject}-official"
            for i, q in enumerate(seed[subject], 1):
                q = dict(q)
                q.update({"id": f"{ch_id}-{i:02d}", "chapter": ch_id, "origin": "official"})
                questions.append(q)
            chapters.append({"id": ch_id, "part": "官方样题", "group": "", "section": "考试大纲（2024 年版）样题",
                             "pages": [], "track": "common", "count": len(seed[subject])})

        for cid, ch in chunks.items():
            if ch["subject"] != subject:
                continue
            p = RAW_DIR / f"{cid}.json"
            if not p.exists():
                continue
            try:
                rec = json.loads(p.read_text(encoding="utf-8"))
            except json.JSONDecodeError as e:
                print(f"  ! {p.name}: bad JSON ({e})")
                continue
            items, errors = validate(subject, rec.get("data"))
            if errors:
                print(f"  {cid}: dropped {len(errors)} invalid item(s)")
            n = 0
            for it in items:
                key = norm_stem(it.get("stem") or it.get("scenario", "")[:80])
                if key in seen:
                    continue
                seen.add(key)
                n += 1
                it.update({
                    "id": f"{cid}-{n:02d}", "chapter": cid, "track": ch["track"],
                    "pages": ch["pages"], "origin": rec.get("engine", "ai"),
                })
                questions.append(it)
            if n:
                chapters.append({k: ch[k] for k in ("id", "part", "group", "section", "pages", "track")} | {"count": n})

        bank = {"subject": subject, "name": name, "chapters": chapters, "questions": questions}
        bank_all[subject] = bank
        (DATA / f"{subject}.json").write_text(json.dumps(bank, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        counts = {}
        for q in questions:
            counts[q["type"]] = counts.get(q["type"], 0) + 1
        index["subjects"].append({"id": subject, "name": name, "count": len(questions), "types": counts,
                                  "file": f"data/{subject}.json"})
        print(f"{name}: {len(questions)} items {counts} in {len(chapters)} chapters")

    # digest covers app code too, so SW cache bumps on any app change (not only bank changes)
    app_sig = (APP / "app.js").read_bytes() + (APP / "styles.css").read_bytes() + (APP / "index.html").read_bytes()
    digest = hashlib.sha1(json.dumps(bank_all, ensure_ascii=False).encode("utf-8") + app_sig).hexdigest()[:10]
    index["version"] = digest
    (DATA / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")

    # bump service-worker cache version so phones pick up the new bank
    sw = APP / "sw.js"
    if sw.exists():
        txt = sw.read_text(encoding="utf-8")
        txt = re.sub(r"const VERSION = '[^']*';", f"const VERSION = '{digest}';", txt)
        sw.write_text(txt, encoding="utf-8")

    # single-file build
    DIST.mkdir(exist_ok=True)
    html = (APP / "index.html").read_text(encoding="utf-8")
    css = (APP / "styles.css").read_text(encoding="utf-8")
    js = (APP / "app.js").read_text(encoding="utf-8")
    payload = json.dumps({"index": index, "banks": bank_all}, ensure_ascii=False, separators=(",", ":"))
    payload = payload.replace("</", "<\\/")
    html = re.sub(r'<link rel="stylesheet" href="styles.css">', lambda m: f"<style>\n{css}\n</style>", html)
    html = re.sub(r'<link rel="manifest"[^>]*>\s*', "", html)
    html = re.sub(
        r'<script src="app.js"></script>',
        lambda m: f"<script>window.__BANK__={payload};window.__SINGLE_FILE__=true;</script>\n<script>\n{js}\n</script>",
        html,
    )
    out = DIST / "核安全题库.html"
    out.write_text(html, encoding="utf-8")
    print(f"version {digest}; single-file build -> {out} ({out.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
