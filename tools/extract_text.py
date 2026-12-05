"""Extract OCR text from the textbooks page by page.

Output: corpus/<subject>/pages.jsonl  (one {"page": n, "text": "..."} per line)
"""
import json
import os
import pathlib

import pymupdf

ROOT = pathlib.Path(__file__).resolve().parent.parent
BOOKS = {
    "law": "2024核安全 相关法律法规.pdf",
    "general": "2024核安全 综合知识.pdf",
    "practice": "2024核安全 专业实务.pdf",
    "case": "2024核安全 案例分析.pdf",
}


def main() -> None:
    for subject, fname in BOOKS.items():
        src = ROOT / "TextBooks" / fname
        out_dir = ROOT / "corpus" / subject
        out_dir.mkdir(parents=True, exist_ok=True)
        doc = pymupdf.open(src)
        with open(out_dir / "pages.jsonl", "w", encoding="utf-8") as f:
            for i, page in enumerate(doc):
                text = page.get_text("text").strip()
                f.write(json.dumps({"page": i + 1, "text": text}, ensure_ascii=False) + "\n")
        print(f"{subject}: {len(doc)} pages -> {out_dir / 'pages.jsonl'}")
        doc.close()


if __name__ == "__main__":
    os.chdir(ROOT)
    main()
