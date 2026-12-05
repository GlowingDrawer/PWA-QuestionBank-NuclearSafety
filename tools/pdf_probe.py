"""Probe PDFs: page count, text-layer coverage, and sample text."""
import sys
import glob
import os

import pymupdf  # noqa: E402


def probe(path: str, sample_pages: int = 3) -> None:
    doc = pymupdf.open(path)
    n = len(doc)
    print(f"\n=== {os.path.basename(path)} ===")
    print(f"pages: {n}  metadata: { {k: v for k, v in doc.metadata.items() if v} }")
    total_chars = 0
    pages_with_text = 0
    pages_with_images = 0
    per_page = []
    for i, page in enumerate(doc):
        txt = page.get_text("text")
        chars = len(txt.strip())
        total_chars += chars
        if chars > 20:
            pages_with_text += 1
        if page.get_images(full=True):
            pages_with_images += 1
        per_page.append(chars)
    print(f"pages with text (>20 chars): {pages_with_text}/{n}")
    print(f"pages with images: {pages_with_images}/{n}")
    print(f"total chars: {total_chars:,}  avg/page: {total_chars / max(n, 1):,.0f}")
    if n:
        nonzero = [c for c in per_page if c > 0]
        if nonzero:
            nonzero.sort()
            print(
                f"chars/page nonzero median: {nonzero[len(nonzero) // 2]:,}  "
                f"min: {nonzero[0]:,}  max: {nonzero[-1]:,}"
            )
    # sample a few pages spread through the book
    idxs = sorted({int(n * f) for f in (0.05, 0.25, 0.5, 0.75)} if n > 10 else range(n))
    for i in idxs[:sample_pages + 1]:
        page = doc[i]
        txt = page.get_text("text").strip()
        print(f"--- page {i + 1} ({page.rect.width:.0f}x{page.rect.height:.0f}pt) "
              f"{len(txt)} chars ---")
        print(txt[:400].replace("\n", " | ") if txt else "(no text)")
    doc.close()


if __name__ == "__main__":
    patterns = sys.argv[1:] or ["TextBooks/*.pdf"]
    files: list[str] = []
    for p in patterns:
        files.extend(glob.glob(p))
    for f in files:
        probe(f)
