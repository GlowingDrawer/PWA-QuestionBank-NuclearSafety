"""Shared helpers: paths, chunk index, validation of model output."""
from __future__ import annotations

import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
PIPELINE = ROOT / "pipeline"
RAW_DIR = ROOT / "questions" / "raw"
SUBJECT_NAMES = {
    "law": "核安全相关法律法规",
    "general": "核安全综合知识",
    "practice": "核安全专业实务",
    "case": "核安全案例分析",
}
TRACK_NAMES = {"common": "必考", "engineering": "核工程", "technology": "核技术"}
KEYS = "ABCDE"


def load_chunks() -> list[dict]:
    return json.loads((ROOT / "corpus" / "chunks.json").read_text(encoding="utf-8"))


def _clean(s) -> str:
    return re.sub(r"\s+", " ", str(s or "")).strip()


def _check_choice(q: dict, errors: list[str], where: str) -> dict | None:
    t = q.get("type")
    stem = _clean(q.get("stem"))
    opts = q.get("options") or []
    ans = sorted({str(a).strip().upper() for a in (q.get("answer") or [])})
    if t not in ("single", "multi"):
        errors.append(f"{where}: bad type {t!r}")
        return None
    if len(stem) < 6:
        errors.append(f"{where}: stem too short")
        return None
    # normalise options -> ordered list keyed A.. by position
    texts = [_clean(o.get("text") if isinstance(o, dict) else o) for o in opts]
    keys = [str(o.get("key", "")).upper() if isinstance(o, dict) else "" for o in opts]
    if keys and keys != list(KEYS[: len(keys)]):
        errors.append(f"{where}: option keys {keys} not sequential")
        return None
    need = (4,) if t == "single" else (4, 5)
    if len(texts) not in need or any(not x for x in texts):
        errors.append(f"{where}: {t} has {len(texts)} options")
        return None
    if len(set(texts)) != len(texts):
        errors.append(f"{where}: duplicate options")
        return None
    valid = set(KEYS[: len(texts)])
    if not ans or not set(ans) <= valid:
        errors.append(f"{where}: answer {ans} invalid")
        return None
    if t == "single" and len(ans) != 1:
        errors.append(f"{where}: single with {len(ans)} answers")
        return None
    if t == "multi" and len(ans) < 2:
        errors.append(f"{where}: multi with {len(ans)} answers")
        return None
    return {"type": t, "stem": stem, "options": texts, "answer": "".join(ans)}


def validate_objective(data: dict) -> tuple[list[dict], list[str]]:
    errors: list[str] = []
    out = []
    for i, q in enumerate((data or {}).get("questions") or []):
        base = _check_choice(q, errors, f"q{i + 1}")
        if not base:
            continue
        base["explanation"] = _clean(q.get("explanation"))
        base["source_quote"] = _clean(q.get("source_quote"))
        base["knowledge_point"] = _clean(q.get("knowledge_point"))
        d = q.get("difficulty")
        base["difficulty"] = d if d in (1, 2, 3) else 2
        out.append(base)
    return out, errors


def validate_case(data: dict) -> tuple[list[dict], list[str]]:
    errors: list[str] = []
    out = []
    for ci, c in enumerate((data or {}).get("cases") or []):
        scen = str(c.get("scenario") or "").strip()
        if len(scen) < 80:
            errors.append(f"case{ci + 1}: scenario too short")
            continue
        subs = []
        for qi, q in enumerate(c.get("questions") or []):
            where = f"case{ci + 1}.q{qi + 1}"
            if q.get("type") == "short":
                ref = str(q.get("reference_answer") or "").strip()
                stem = _clean(q.get("stem"))
                if len(stem) < 4 or len(ref) < 10:
                    errors.append(f"{where}: short answer incomplete")
                    continue
                subs.append({
                    "type": "short", "stem": stem, "reference_answer": ref,
                    "key_points": [_clean(k) for k in (q.get("key_points") or []) if _clean(k)],
                    "explanation": _clean(q.get("explanation")),
                })
            else:
                base = _check_choice(q, errors, where)
                if base:
                    base["explanation"] = _clean(q.get("explanation"))
                    subs.append(base)
        if len(subs) < 3:
            errors.append(f"case{ci + 1}: only {len(subs)} valid sub-questions")
            continue
        out.append({"type": "case", "title": _clean(c.get("title")), "scenario": scen, "subs": subs})
    return out, errors


def validate(subject: str, data: dict):
    return validate_case(data) if subject == "case" else validate_objective(data)
