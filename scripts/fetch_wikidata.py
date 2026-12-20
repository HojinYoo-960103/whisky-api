"""
위키데이터에서 스코틀랜드 증류소의 설립연도·소유사·위키데이터 ID를 받아
raw/wikidata.json 으로 저장한다. 그다음 build.py를 다시 실행하면 자동으로 합쳐진다.

실행: python scripts/fetch_wikidata.py   (인터넷에서 query.wikidata.org 접속 필요)
필요 패키지: pip install requests
"""
import csv
import json
import re
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"

# 위스키 증류소(Q10373548) 또는 그 하위 분류이면서 국가가 영국(Q145)인 항목
# (주의: Q131734는 '양조장(brewery)'이라 맥주 회사만 나온다)
# (처음엔 스코틀랜드(Q22) 행정구역을 P131+로 따라갔지만 타임아웃이 나서 단순화함.
#  스코틀랜드 밖 증류소가 섞여도 아래 이름 매칭에서 걸러진다.)
QUERY = """
SELECT ?item ?itemLabel (MIN(YEAR(?inception)) AS ?founded)
       (GROUP_CONCAT(DISTINCT ?ownerLabel; separator=" / ") AS ?owners)
WHERE {
  ?item wdt:P31/wdt:P279* wd:Q10373548 ;
        wdt:P17 wd:Q145 .
  OPTIONAL { ?item wdt:P571 ?inception }
  OPTIONAL { ?item wdt:P127|wdt:P749 ?owner . ?owner rdfs:label ?ownerLabel FILTER(LANG(?ownerLabel)="en") }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}
GROUP BY ?item ?itemLabel
"""

# 데이터셋 이름과 위키데이터 이름이 다른 경우
ALIASES = {
    "ancnoc": "knockdhu",
    "isle-of-jura": "jura",
    "glenallachie": "glenallachie",
    "speyburn": "speyburn-glenlivet",  # 위키데이터 이름: Speyburn-Glenlivet distillery
}


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def norm(label: str) -> str:
    s = slugify(label)
    s = re.sub(r"-?(distillery|whisky)$", "", s)
    s = re.sub(r"^the-", "", s)  # 'The Macallan' → 'macallan'
    return s.replace("-", "")


def main():
    r = requests.get(
        "https://query.wikidata.org/sparql",
        params={"query": QUERY, "format": "json"},
        headers={"User-Agent": "whisky-api-study/0.1 (personal project)"},
        timeout=60,
    )
    r.raise_for_status()
    rows = r.json()["results"]["bindings"]
    wiki = {}
    for b in rows:
        key = norm(b["itemLabel"]["value"])
        wiki.setdefault(key, {
            "wikidata_id": b["item"]["value"].rsplit("/", 1)[-1],
            "label": b["itemLabel"]["value"],
            "founded": int(b["founded"]["value"]) if "founded" in b else None,
            "owner": b.get("owners", {}).get("value") or None,
        })

    names = [row["distillery"] for row in csv.DictReader(open(RAW / "whisky_wishart.csv", encoding="utf-8"))]
    out, missing = [], []
    for name in names:
        slug = slugify(name)
        key = norm(ALIASES.get(slug, slug))
        if key in wiki:
            out.append({"slug": slug, **wiki[key]})
        else:
            missing.append(name)

    (RAW / "wikidata.json").write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"매칭 {len(out)}개 / 미매칭 {len(missing)}개")
    if missing:
        print("미매칭(ALIASES에 추가해서 다시 실행):", ", ".join(missing))


if __name__ == "__main__":
    main()
