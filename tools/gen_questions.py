"""Drive a local LLM agent (Codex CLI, or DeepSeek API) to generate questions chunk by chunk.

Examples
--------
  # see what would be generated (no model calls)
  python tools/gen_questions.py --plan

  # generate with Codex CLI, 3 chunks in parallel, only the law subject
  python tools/gen_questions.py --engine codex --subject law --workers 3

  # try just two chunks first
  python tools/gen_questions.py --engine codex --only law-001,case-001

  # use DeepSeek API instead (needs env DEEPSEEK_API_KEY)
  python tools/gen_questions.py --engine deepseek --subject general

  # just write the prompts to questions/prompts/ (paste into any chat model yourself,
  # save the JSON reply as questions/raw/<chunk_id>.json)
  python tools/gen_questions.py --engine manual

Results are written to questions/raw/<chunk_id>.json. Chunks that already have a
valid result are skipped, so the command can be re-run / resumed at any time.
Then run tools/build_bank.py to rebuild the app's question bank.
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

from qbank_lib import PIPELINE, RAW_DIR, ROOT, load_chunks, validate

PRINT_LOCK = threading.Lock()


def log(*a):
    with PRINT_LOCK:
        print(*a, flush=True)


# ------------------------------------------------------------------ prompt
def plan_counts(chunk: dict, density: int) -> dict:
    if chunk["subject"] == "case":
        return {"n_cases": 2 if chunk["chars"] > 1800 else 1}
    n = max(2, min(15, round(chunk["chars"] / density)))
    n_multi = max(1, round(n * 0.3))
    return {"n_total": n, "n_single": n - n_multi, "n_multi": n_multi}


def build_prompt(chunk: dict, density: int) -> str:
    text = (ROOT / chunk["file"]).read_text(encoding="utf-8")
    location = " / ".join(x for x in (chunk["part"], chunk["group"], chunk["section"]) if x)
    pages = f"{chunk['pages'][0]}-{chunk['pages'][1]}"
    counts = plan_counts(chunk, density)
    if chunk["subject"] == "case":
        tpl = (PIPELINE / "case_prompt.md").read_text(encoding="utf-8")
        return tpl.format(location=location, pages=pages, text=text, **counts)
    tpl = (PIPELINE / "objective_prompt.md").read_text(encoding="utf-8")
    law_hint = ""
    if chunk["subject"] == "law":
        law_hint = "\n- 法规类题目重点考查条款中的责任主体、主管部门、时限、条件、程序、罚则和用语含义，题干中写明法规名称。"
    return tpl.format(
        subject_name=chunk["subject_name"], location=location, pages=pages,
        text=text, law_hint=law_hint, **counts,
    )


def schema_path(chunk: dict) -> str:
    name = "case.schema.json" if chunk["subject"] == "case" else "objective.schema.json"
    return str(PIPELINE / name)


def parse_json_loose(s: str) -> dict:
    s = s.strip()
    m = re.search(r"```(?:json)?\s*(.*?)```", s, re.S)
    if m:
        s = m.group(1)
    start = s.find("{")
    end = s.rfind("}")
    if start < 0 or end < 0:
        raise ValueError("no JSON object in model output")
    return json.loads(s[start : end + 1])


# ------------------------------------------------------------------ engines
def run_codex(prompt: str, chunk: dict, args) -> dict:
    exe = shutil.which("codex") or shutil.which("codex.cmd")
    if not exe:
        raise RuntimeError("找不到 codex 命令。请先安装：npm i -g @openai/codex ，并运行一次 codex 登录。")
    with tempfile.TemporaryDirectory() as td:
        out_file = os.path.join(td, "last.json")
        cmd = [
            exe, "exec",
            "--ephemeral",
            "--skip-git-repo-check",
            "--sandbox", "read-only",
            "--color", "never",
            "-C", td,
            "--output-schema", schema_path(chunk),
            "--output-last-message", out_file,
        ]
        if args.model:
            cmd += ["-m", args.model]
        if args.reasoning:
            cmd += ["-c", f"model_reasoning_effort={args.reasoning}"]
        for extra in args.codex_arg or []:
            cmd += extra.split()
        cmd.append("-")  # read prompt from stdin
        proc = subprocess.run(
            cmd, input=prompt, text=True, encoding="utf-8", errors="replace",
            capture_output=True, timeout=args.timeout,
        )
        if proc.returncode != 0 or not os.path.exists(out_file):
            tail = (proc.stderr or proc.stdout or "")[-1500:]
            raise RuntimeError(f"codex exited {proc.returncode}: {tail}")
        with open(out_file, encoding="utf-8") as f:
            return parse_json_loose(f.read())


def run_openai_compat(prompt: str, chunk: dict, base: str, key: str, model: str, timeout: int, extra: dict | None = None) -> dict:
    schema = open(schema_path(chunk), encoding="utf-8").read()
    body = {
        "model": model,
        "messages": [
            {"role": "system", "content": "你只输出严格合法的 JSON 对象，不要输出任何额外说明或 Markdown 围栏以外的文字。注意：JSON 字符串值内部禁止出现未转义的英文双引号 \"，中文引号一律使用“”或「」。输出必须符合以下 JSON Schema：\n" + schema},
            {"role": "user", "content": prompt},
        ],
        "response_format": {"type": "json_object"},
        "temperature": 0.6,
        "max_tokens": 8192,
    }
    if extra:
        body.update(extra)
    req = urllib.request.Request(
        base.rstrip("/") + "/chat/completions",
        data=json.dumps(body).encode("utf-8"),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            resp = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:400]
        if e.code == 429:
            time.sleep(5)
        raise RuntimeError(f"HTTP {e.code}: {detail}") from e
    return parse_json_loose(resp["choices"][0]["message"]["content"])


def run_deepseek(prompt: str, chunk: dict, args) -> dict:
    key = os.environ.get("DEEPSEEK_API_KEY")
    if not key:
        raise RuntimeError("请先设置环境变量 DEEPSEEK_API_KEY")
    base = os.environ.get("DEEPSEEK_BASE_URL", "https://api.deepseek.com")
    return run_openai_compat(prompt, chunk, base, key, args.model or "deepseek-chat", args.timeout)


def run_qwen(prompt: str, chunk: dict, args) -> dict:
    key = os.environ.get("QWen_API_KEY") or os.environ.get("DASHSCOPE_API_KEY")
    if not key:
        raise RuntimeError("请先设置环境变量 QWen_API_KEY")
    base = os.environ.get("QWEN_BASE_URL", "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1")
    model = args.model or "qwen4-max"
    return run_openai_compat(prompt, chunk, base, key, model, args.timeout)


ENGINES = {"codex": run_codex, "deepseek": run_deepseek, "qwen": run_qwen}


# ------------------------------------------------------------------ main loop
def raw_path(chunk_id: str):
    return RAW_DIR / f"{chunk_id}.json"


def already_done(chunk: dict) -> bool:
    p = raw_path(chunk["id"])
    if not p.exists():
        return False
    try:
        rec = json.loads(p.read_text(encoding="utf-8"))
        items, _ = validate(chunk["subject"], rec.get("data"))
        return len(items) > 0
    except Exception:
        return False


def process(chunk: dict, args) -> tuple[str, int, str]:
    prompt = build_prompt(chunk, args.density)
    engine = ENGINES[args.engine]
    expected = plan_counts(chunk, args.density)
    want = expected.get("n_total") or expected.get("n_cases")
    last_err = ""
    for attempt in range(1, args.retries + 2):
        try:
            data = engine(prompt, chunk, args)
            items, errors = validate(chunk["subject"], data)
            if items and len(items) >= max(1, want // 2):
                rec = {
                    "chunk_id": chunk["id"],
                    "engine": args.engine,
                    "model": args.model or "",
                    "generated_at": dt.datetime.now().isoformat(timespec="seconds"),
                    "validation_errors": errors,
                    "data": data,
                }
                raw_path(chunk["id"]).write_text(json.dumps(rec, ensure_ascii=False, indent=1), encoding="utf-8")
                return chunk["id"], len(items), "ok" + (f" ({len(errors)} dropped)" if errors else "")
            last_err = f"only {len(items)} valid items; {errors[:3]}"
        except Exception as e:  # noqa: BLE001
            last_err = str(e)[:500]
        log(f"  ! {chunk['id']} attempt {attempt} failed: {last_err}")
    return chunk["id"], 0, "FAILED: " + last_err


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--engine", choices=["codex", "deepseek", "qwen", "manual"], default="codex")
    ap.add_argument("--subject", choices=["law", "general", "practice", "case"], action="append",
                    help="limit to subject(s); repeatable")
    ap.add_argument("--track", choices=["common", "engineering", "technology"], action="append",
                    help="limit to track(s); repeatable")
    ap.add_argument("--only", help="comma separated chunk ids, e.g. law-001,law-002")
    ap.add_argument("--limit", type=int, default=0, help="process at most N chunks")
    ap.add_argument("--workers", type=int, default=2, help="parallel model calls")
    ap.add_argument("--density", type=int, default=700, help="chars of textbook per question (lower = more questions)")
    ap.add_argument("--model", default="", help="model name passed to the engine (-m for codex)")
    ap.add_argument("--reasoning", default="", help="codex model_reasoning_effort: low|medium|high")
    ap.add_argument("--codex-arg", action="append", help="extra raw args for codex exec, repeatable")
    ap.add_argument("--timeout", type=int, default=900, help="seconds per model call")
    ap.add_argument("--retries", type=int, default=1)
    ap.add_argument("--force", action="store_true", help="regenerate even if a valid result exists")
    ap.add_argument("--plan", action="store_true", help="only print the plan")
    args = ap.parse_args()

    chunks = load_chunks()
    if args.subject:
        chunks = [c for c in chunks if c["subject"] in args.subject]
    if args.track:
        chunks = [c for c in chunks if c["track"] in args.track]
    if args.only:
        ids = {x.strip() for x in args.only.split(",")}
        chunks = [c for c in chunks if c["id"] in ids]

    if args.plan:
        tot = {}
        for c in chunks:
            n = plan_counts(c, args.density)
            k = c["subject"]
            tot[k] = tot.get(k, 0) + (n.get("n_total") or n.get("n_cases"))
        done = sum(1 for c in chunks if already_done(c))
        print(f"{len(chunks)} chunks, {done} already done")
        for k, v in tot.items():
            print(f"  {k}: ~{v} {'cases' if k == 'case' else 'questions'}")
        return

    if args.engine == "manual":
        out = ROOT / "questions" / "prompts"
        out.mkdir(parents=True, exist_ok=True)
        for c in chunks:
            (out / f"{c['id']}.md").write_text(build_prompt(c, args.density), encoding="utf-8")
        print(f"wrote {len(chunks)} prompts to {out}")
        print("把模型回复的 JSON 保存为 questions/raw/<chunk_id>.json，格式：{\"chunk_id\":..., \"data\": <模型 JSON>}")
        return

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    todo = [c for c in chunks if args.force or not already_done(c)]
    if args.limit:
        todo = todo[: args.limit]
    log(f"engine={args.engine} workers={args.workers}: {len(todo)} chunks to generate "
        f"({len(chunks) - len(todo)} skipped as done)")
    ok = fail = items = 0
    with cf.ThreadPoolExecutor(max_workers=max(1, args.workers)) as ex:
        futs = {ex.submit(process, c, args): c for c in todo}
        for i, fut in enumerate(cf.as_completed(futs), 1):
            cid, n, status = fut.result()
            items += n
            if n:
                ok += 1
            else:
                fail += 1
            log(f"[{i}/{len(todo)}] {cid}: {n} items {status}")
    log(f"done: {ok} ok, {fail} failed, {items} items. Next: python tools/build_bank.py")


if __name__ == "__main__":
    main()
