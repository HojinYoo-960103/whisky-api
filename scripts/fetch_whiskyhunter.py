"""
Whisky Hunter(whiskyhunter.net)의 증류소 이름표(slug)와 우리 id의 대응표를 만든다.
결과: data/whiskyhunter_slugs.json  ({"laphroaig": "laphroaig", "ancnoc": "knockdhu", ...})
Worker의 /api/distilleries/:id/price 가 이 표를 보고 Whisky Hunter API를 호출한다.

실행: python scripts/fetch_whiskyhunter.py
"""
import json
import re
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
API = "https://whiskyhunter.net/api"
HEADERS = {"User-Agent": "whisky-api-study/0.1 (personal project)"}

# 이름이 달라 자동으로 안 맞는 곳 (우리 id → Whisky Hunter slug)
ALIASES = {
    "ancnoc": "knockdhu",          # 제품명 AnCnoc, 증류소명 Knockdhu
    "old-pulteney": "pulteney",    # 제품명 Old Pulteney, 증류소명 Pulteney
}


def norm(s: str) -> str:
    s = s.lower()
    s = re.sub(r"\b(the|distillery|distillers?)\b", "", s)
    return re.sub(r"[^a-z0-9]", "", s)


def main():
    info = requests.get(f"{API}/distilleries_info/", headers=HEADERS, timeout=60).json()
    slugs = {w["slug"] for w in info}
    by_name = {}
    for w in info:
        by_name.setdefault(norm(w["name"]), w["slug"])
        by_name.setdefault(norm(w["slug"]), w["slug"])

    ours = json.loads((ROOT / "data" / "distilleries.json").read_text(encoding="utf-8"))["distilleries"]
    mapping, missing = {}, []
    for d in ours:
        slug = ALIASES.get(d["id"]) or by_name.get(norm(d["name"])) or by_name.get(norm(d["id"]))
        if slug in slugs:
            mapping[d["id"]] = slug
        else:
            missing.append(d["id"])

    # 실제로 시세 데이터가 있는지 하나씩 확인 (서버에 부담 주지 않게 천천히)
    empty = []
    latest = []
    for i, (our_id, slug) in enumerate(mapping.items(), 1):
        rows = requests.get(f"{API}/distillery_data/{slug}/", headers=HEADERS, timeout=60).json()
        if not rows:
            empty.append(our_id)
        else:
            latest.append(max(r["dt"] for r in rows))
        print(f"\r확인 중 {i}/{len(mapping)}", end="")
        time.sleep(0.3)
    print()

    out = ROOT / "data" / "whiskyhunter_slugs.json"
    out.write_text(json.dumps(mapping, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"대응 {len(mapping)}개 / 미매칭 {len(missing)}개 → {out.relative_to(ROOT)}")
    if missing:
        print("미매칭(ALIASES에 추가):", ", ".join(missing))
    if empty:
        print("시세 데이터 없음:", ", ".join(empty))
    if latest:
        print(f"가장 최근 자료 월: {max(latest)} (가장 오래된 최신월: {min(latest)})")


if __name__ == "__main__":
    main()
