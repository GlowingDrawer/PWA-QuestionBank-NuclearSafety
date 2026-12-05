import json, re, sys
sys.stdout.reconfigure(encoding="utf-8")
subj = sys.argv[1]
lo, hi = int(sys.argv[2]), int(sys.argv[3])
for line in open(f"corpus/{subj}/pages.jsonl", encoding="utf-8"):
    p = json.loads(line)
    if lo <= p["page"] <= hi:
        print("##", p["page"], p["text"][:1500].replace("\n", " | "))
