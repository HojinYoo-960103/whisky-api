# 위스키 증류소 데이터 (1단계 결과물)

스코틀랜드 싱글몰트 증류소 86곳의 **맛 프로필 + 지역 + 위치 + 한국어 정보**를 하나의 JSON으로 합친 데이터입니다.
2단계(Cloudflare Workers API)에서 `data/distilleries.json`을 그대로 불러와 사용합니다.

## 폴더 구조
```
whisky/
├─ raw/
│  ├─ d.whisky.rda          원본 (R 패키지 DescTools의 d.whisky 데이터셋)
│  ├─ whisky_wishart.csv    원본을 CSV로 바꾼 것
│  └─ wikidata.json         (fetch_wikidata.py 실행 시 생성)
├─ data/
│  ├─ distilleries.json     ★ 최종 통합 데이터 (API용)
│  └─ distilleries.csv      확인용 (엑셀에서 바로 열림)
├─ scripts/
│  ├─ build.py              통합 스크립트
│  └─ fetch_wikidata.py     위키데이터 설립연도·소유사 받기
└─ requirements.txt
```

## 데이터 항목 (증류소 1곳)
| 필드 | 예시 | 설명 |
|---|---|---|
| `id` | `laphroaig` | 영문 키 (다른 자료와 연결할 때 쓰는 이름표) |
| `name` / `name_ko` | Laphroaig / 라프로익 | 영문·한글 이름 |
| `region` / `region_ko` | islay / 아일라 | 생산 지역 |
| `flavors` | `{"smoky": 4, ...}` | 12개 맛 항목, 0(없음)~4(매우 강함) |
| `description_ko` | 묵직한 바디, 스모키(피트)·약품향(짠맛) 풍미가 두드러짐 | 맛 점수에서 자동 생성한 설명 |
| `location` | `{"lat": 55.63, "lng": -6.15}` | 위경도 (원본 영국 격자 좌표를 변환) |
| `founded` / `owner` / `wikidata_id` | 1815 / Suntory Global Spirits / Q51888 | 위키데이터에서 보강 (owner는 절반가량 비어 있음) |

## 실행 방법
```bash
pip install -r requirements.txt
python scripts/build.py              # data/ 폴더 다시 생성
```

### 위키데이터 보강 (선택)
```bash
python scripts/fetch_wikidata.py     # raw/wikidata.json 생성
python scripts/build.py              # 다시 합치기 → founded, owner 채워짐
```
- 이름이 달라 매칭 안 된 증류소가 출력되면, `fetch_wikidata.py`의 `ALIASES`에 추가하고 다시 실행합니다.
- 현재 86개 모두 매칭됩니다. 위키데이터 서버가 502 오류를 내면 잠시 뒤 다시 실행하세요.

## API (2단계, Cloudflare Workers)
```bash
npm install
npm test          # 로직 테스트
npm run dev       # http://127.0.0.1:8787 에서 로컬 실행
```
| 주소 | 설명 |
|---|---|
| `GET /api/distilleries?region=islay` | 증류소 목록 (region 선택) |
| `GET /api/distilleries/laphroaig` | 증류소 상세 |
| `GET /api/recommend?like=laphroaig&limit=3` | 비슷한 증류소 (12개 맛 항목 코사인 유사도) |
| `GET /api/recommend?smoky=4&sweetness=1` | 맛 점수로 추천 (지정한 항목만, 거리 기반 유사도) |
| `GET /api/distilleries/laphroaig/price?months=12` | 경매 시세 (Whisky Hunter 월별 낙찰 통계, GBP, 하루 캐시) |

배포 주소: https://whisky-api.whisky-api.workers.dev

## 웹 화면 (3단계)
**https://hojinyoo-960103.github.io/whisky-api/**

`docs/` 폴더의 정적 페이지가 위 API를 호출합니다 (GitHub Pages로 배포, master 브랜치 `/docs`).
로컬에서 보기: 저장소 폴더에서 `python -m http.server 8000` → http://127.0.0.1:8000/docs/

시세 대응표(`data/whiskyhunter_slugs.json`)는 `python scripts/fetch_whiskyhunter.py`로 다시 만들 수 있습니다.
Whisky Hunter 자료는 2024년 11월까지만 있습니다.

응답의 `reasons`에는 왜 비슷한지(공통으로 강한 맛, 또는 요청 값과 가까운 맛)가 들어 있습니다.

## 출처와 이용 조건
- **맛 분류 데이터**: David Wishart, *Whisky Classified*의 86개 증류소·12개 맛 항목 분류. R 패키지 DescTools(GPL-2 이상)에 포함된 `d.whisky` 데이터셋에서 추출했습니다. 공개·배포할 때는 이 출처를 함께 표기하세요.
- **위키데이터**: CC0 (자유 이용)
- **경매 시세**: [Whisky Hunter](https://whiskyhunter.net) 공개 API의 월별 낙찰 통계 (API가 실시간으로 대신 호출하며, 출처를 응답에 표기)

## 한계
- 맛 점수는 **병 단위가 아니라 증류소 단위**입니다. 같은 증류소라도 숙성 연수·캐스크에 따라 맛이 다릅니다.
- 오래전에 정리된 자료라 현재 제품과 차이가 있을 수 있습니다.
- 스코틀랜드 싱글몰트만 있습니다 (일본·대만·블렌디드 없음).
- `name_ko`는 국내 통용 표기를 기준으로 정리했으며, 수입사마다 표기가 다를 수 있습니다.
