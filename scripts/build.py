"""
위스키 증류소 데이터 통합 스크립트

입력
  raw/whisky_wishart.csv   : Wishart 맛 분류 데이터 (R 패키지 DescTools의 d.whisky)
  raw/wikidata.json        : (선택) fetch_wikidata.py로 받은 설립연도·소유사 정보
출력
  data/distilleries.json   : API에서 그대로 쓸 통합 데이터
  data/distilleries.csv    : 엑셀·시트에서 확인용

실행: python scripts/build.py
"""
import csv
import json
import re
from datetime import date
from pathlib import Path

from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw"
OUT = ROOT / "data"

FLAVORS = ["body", "sweetness", "smoky", "medicinal", "tobacco", "honey",
           "spicy", "winey", "nutty", "malty", "fruity", "floral"]

FLAVOR_KO = {
    "body": "바디감", "sweetness": "단맛", "smoky": "스모키(피트)",
    "medicinal": "약품향(짠맛)", "tobacco": "담배(유황)향", "honey": "꿀(바닐라)",
    "spicy": "스파이시(나무)", "winey": "와인(셰리)", "nutty": "견과(크림)",
    "malty": "몰트(곡물)", "fruity": "과일향", "floral": "꽃향",
}

REGION_KO = {
    "speyside": "스페이사이드", "highland": "하이랜드", "islay": "아일라",
    "islands": "아일랜즈(섬)", "lowland": "로우랜드", "campbeltown": "캠벨타운",
}

NAME_KO = {
    "Aberfeldy": "애버펠디", "Aberlour": "아벨라워", "AnCnoc": "아녹",
    "Ardbeg": "아드벡", "Ardmore": "아드모어", "Arran": "아란",
    "Auchentoshan": "오켄토션", "Auchroisk": "오크로이스크", "Aultmore": "올트모어",
    "Balblair": "발블레어", "Balmenach": "발메낙", "Balvenie": "발베니",
    "Ben Nevis": "벤네비스", "Benriach": "벤리악", "Benrinnes": "벤리네스",
    "Benromach": "벤로막", "Bladnoch": "블라드녹", "Blair Athol": "블레어 아솔",
    "Bowmore": "보모어", "Bruichladdich": "브룩라디", "Bunnahabhain": "부나하벤",
    "Caol Ila": "쿨일라", "Cardhu": "카듀", "Clynelish": "클라이넬리시",
    "Cragganmore": "크래간모어", "Craigellachie": "크라겔라키", "Dailuaine": "달루안",
    "Dalmore": "달모어", "Dalwhinnie": "달위니", "Deanston": "딘스톤",
    "Dufftown": "더프타운", "Edradour": "에드라두어", "Fettercairn": "페터캐런",
    "Glen Elgin": "글렌 엘긴", "Glen Garioch": "글렌 기어리", "Glen Grant": "글렌 그란트",
    "Glen Keith": "글렌 키스", "Glen Moray": "글렌 모레이", "Glen Ord": "글렌 오드",
    "Glen Scotia": "글렌 스코시아", "Glen Spey": "글렌 스페이", "Glenallachie": "글렌알라키",
    "Glendronach": "글렌드로낙", "Glendullan": "글렌듈란", "Glenfarclas": "글렌파클라스",
    "Glenfiddich": "글렌피딕", "Glengoyne": "글렌고인", "Glenkinchie": "글렌킨치",
    "Glenlivet": "글렌리벳", "Glenlossie": "글렌로시", "Glenmorangie": "글렌모렌지",
    "Glenrothes": "글렌로시스", "Glenturret": "글렌터렛", "Highland Park": "하이랜드 파크",
    "Inchgower": "인치고워", "Isle of Jura": "아일 오브 주라", "Knockando": "녹칸두",
    "Lagavulin": "라가불린", "Laphroaig": "라프로익", "Linkwood": "링크우드",
    "Loch Lomond": "로크 로몬드", "Longmorn": "롱몬", "Macallan": "맥캘란",
    "Macduff": "맥더프", "Mannochmore": "매노크모어", "Miltonduff": "밀튼더프",
    "Mortlach": "모틀락", "Oban": "오반", "Old Pulteney": "올드 풀트니",
    "Royal Brackla": "로열 브라클라", "Royal Lochnagar": "로열 로크나가", "Scapa": "스카파",
    "Speyburn": "스페이번", "Speyside": "스페이사이드", "Springbank": "스프링뱅크",
    "Strathisla": "스트라스아일라", "Strathmill": "스트라스밀", "Talisker": "탈리스커",
    "Tamdhu": "탐두", "Tamnavulin": "탐나불린", "Teaninich": "티니닉",
    "Tobermory": "토버모리", "Tomatin": "토마틴", "Tomintoul": "토민타울",
    "Tormore": "토모어", "Tullibardine": "툴리바딘",
}

# 영국 격자 좌표(OSGB36, EPSG:27700) → 위경도(WGS84, EPSG:4326)
TO_WGS84 = Transformer.from_crs("EPSG:27700", "EPSG:4326", always_xy=True)


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def describe(f: dict) -> str:
    """맛 점수만으로 한국어 한 줄 설명을 만든다 (데이터에 없는 내용은 넣지 않음)."""
    body = f["body"]
    body_txt = "가벼운 바디" if body <= 1 else ("중간 바디" if body == 2 else "묵직한 바디")
    others = [k for k in FLAVORS if k != "body"]
    strong = sorted([k for k in others if f[k] >= 3], key=lambda k: -f[k])
    if strong:
        notes = "·".join(FLAVOR_KO[k] for k in strong[:3])
        return f"{body_txt}, {notes} 풍미가 두드러짐"
    top = sorted(others, key=lambda k: -f[k])[:2]
    notes = "·".join(FLAVOR_KO[k] for k in top)
    return f"{body_txt}의 균형 잡힌 스타일, {notes} 위주"


def load_wikidata() -> dict:
    p = RAW / "wikidata.json"
    if not p.exists():
        return {}
    return {d["slug"]: d for d in json.loads(p.read_text(encoding="utf-8"))}


def main():
    wiki = load_wikidata()
    rows = list(csv.DictReader(open(RAW / "whisky_wishart.csv", encoding="utf-8")))
    items = []
    for r in rows:
        r = {k: v.strip() for k, v in r.items()}
        name = r["distillery"]
        slug = slugify(name)
        flavors = {k: int(float(r[k])) for k in FLAVORS}
        lng, lat = TO_WGS84.transform(float(r["latitude"]), float(r["longitude"]))
        w = wiki.get(slug, {})
        items.append({
            "id": slug,
            "name": name,
            "name_ko": NAME_KO.get(name, name),
            "region": r["region"],
            "region_ko": REGION_KO[r["region"]],
            "flavors": flavors,
            "description_ko": describe(flavors),
            "location": {
                "postcode": r["postcode"].strip(),
                "lat": round(lat, 5),
                "lng": round(lng, 5),
            },
            "founded": w.get("founded"),
            "owner": w.get("owner"),
            "wikidata_id": w.get("wikidata_id"),
        })

    out = {
        "meta": {
            "count": len(items),
            "flavor_scale": "0(없음) ~ 4(매우 강함)",
            "flavors": {k: FLAVOR_KO[k] for k in FLAVORS},
            "sources": [
                "David Wishart, 'Whisky Classified' 맛 분류 데이터 (86개 증류소, 12개 맛 항목) — "
                "R 패키지 DescTools의 d.whisky 데이터셋(GPL-2 이상)에서 추출",
                "위키데이터(CC0) — 설립연도·소유사 (raw/wikidata.json이 있을 때만)",
            ],
            "notes": [
                "맛 점수는 병 단위가 아닌 증류소 단위이며, 오래전에 정리된 자료라 현재 제품과 다를 수 있음",
                "description_ko는 맛 점수에서 자동 생성한 문장임",
                "location은 원본의 영국 격자 좌표(OSGB36)를 위경도로 변환한 값",
            ],
            "built": date.today().isoformat(),
        },
        "distilleries": items,
    }

    OUT.mkdir(exist_ok=True)
    (OUT / "distilleries.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")

    with open(OUT / "distilleries.csv", "w", newline="", encoding="utf-8-sig") as fp:
        w = csv.writer(fp)
        w.writerow(["id", "name", "name_ko", "region", "region_ko", *FLAVORS,
                    "description_ko", "lat", "lng", "founded", "owner"])
        for d in items:
            w.writerow([d["id"], d["name"], d["name_ko"], d["region"], d["region_ko"],
                        *[d["flavors"][k] for k in FLAVORS], d["description_ko"],
                        d["location"]["lat"], d["location"]["lng"],
                        d["founded"] or "", d["owner"] or ""])

    print(f"완료: {len(items)}개 증류소 → data/distilleries.json, data/distilleries.csv")
    print(f"위키데이터 병합: {sum(1 for d in items if d['wikidata_id'])}개")


if __name__ == "__main__":
    main()
