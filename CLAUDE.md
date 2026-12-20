# 위스키 API 프로젝트 — Claude Code 작업 안내

## 프로젝트 목적
공개 자료(시음 경험 없이)를 바탕으로 위스키 정보·추천 API를 만들고, 웹 화면에서 직접 써 본다.
API 개념 학습용 보고서("API 개념 및 만드는 방법 조사 보고서")의 실습 사례이기도 하다.
사용자는 한국어로 소통하며, 코딩 초보~중급이므로 단계마다 무엇을 왜 하는지 짧게 설명할 것.

## 지금까지 완료한 것 (1단계: 데이터 준비)
- `raw/d.whisky.rda` → `raw/whisky_wishart.csv`: Wishart 맛 분류 데이터 (스코틀랜드 싱글몰트 86개 증류소, 12개 맛 항목 0~4점). 출처: R 패키지 DescTools(GPL-2+)의 d.whisky.
- `scripts/build.py`: CSV → `data/distilleries.json`, `data/distilleries.csv`
  - 영문 키(id, 예: `laphroaig`), 한글 이름, 지역(영/한), 맛 점수, 자동 생성 한국어 설명, 위경도(OSGB36→WGS84 변환)
- `scripts/fetch_wikidata.py`: 위키데이터에서 설립연도·소유사를 받아 `raw/wikidata.json` 저장 → build.py 재실행 시 병합.
  - 2026-12-20 실행 완료: 86/86 매칭. 클래스는 Q10373548(위스키 증류소)이고 Q131734는 양조장이라 쓰면 안 됨. P131+는 타임아웃이 나서 P17=Q145(영국)로 바꿈.
  - founded는 85개, owner(P127|P749)는 42개만 채워짐 (위키데이터에 소유사 정보가 없는 곳이 많음)
  - 미매칭 증류소는 `ALIASES`에 추가. (예: AnCnoc의 실제 증류소명은 Knockdhu)

## 2단계 진행 상황
- 4·5번 완료 (`src/logic.js` 로직, `src/index.js` Worker 라우팅, `test/logic.test.js`)
  - 실행: `npm run dev` (로컬 http://127.0.0.1:8787), 테스트: `npm test`, 배포: `npm run deploy` (Cloudflare 로그인 필요)
  - 결정사항: 맛 점수로 추천할 때는 **지정한 항목만 비교**. 단, 항목이 적으면 코사인이 크기를 무시하므로(smoky=1과 4가 같은 점수) 이 모드는 거리 기반 유사도(1 - 거리/최대거리)를 쓰고, `like=`는 12개 항목 코사인을 씀
  - 알 수 없는 파라미터(오타)는 무시하지 않고 400으로 응답
- 2026-12-20 배포 완료: https://whisky-api.whisky-api.workers.dev (예: `/api/recommend?like=laphroaig`)
- 6번 완료: `GET /api/distilleries/:id/price?months=12` (기본 12, 1~240)
  - 대응표: `python scripts/fetch_whiskyhunter.py` → `data/whiskyhunter_slugs.json` (86/86, AnCnoc→knockdhu, Old Pulteney→pulteney)
  - Whisky Hunter 자료는 2024-11에서 멈춰 있음 (2026-12 확인). 응답 note에 최신 월 표시
  - Cache API(`caches.default`)로 하루 캐시, `X-Cache: HIT/MISS` 헤더로 확인 가능 (workers.dev에서도 HIT 확인됨)
  - summary.mean_per_lot은 월 평균의 평균이 아니라 총액÷병 수
- 7번(관세청)은 보류, 3단계로 먼저 넘어감

## 3단계 진행 상황
- 8번 웹 화면 작성: `docs/` (index.html, style.css, app.js — 빌드 도구 없는 순수 HTML/JS, Leaflet 1.9.4만 CDN)
  - 맛 슬라이더(체크한 항목만 전송) / 좋아하는 증류소 추천, 상세(레이더 + 비교 대상 겹치기 + 표), 시세(요약 + 꺾은선 + 표), 지도(지역 필터)
  - 주소 끝 `#laphroaig`로 특정 증류소 바로 열기
  - 로컬 확인: 저장소 폴더에서 `python -m http.server 8000` → http://127.0.0.1:8000/docs/
  - 스크린샷 확인용 파일은 `.shot/` (gitignore). headless Edge는 창 최소 너비가 있어 모바일은 390px iframe으로 확인할 것
- 2026-12-20 공개: 저장소 https://github.com/HojinYoo-960103/whisky-api (Public), 화면 https://hojinyoo-960103.github.io/whisky-api/
  - Pages: master 브랜치 /docs. `git push`하면 1~2분 뒤 자동 반영. gh CLI(Scoop 설치)로 로그인되어 있음
- 다음: 9번(시음노트 API, 실제 시음 시작 후) / 10번(보고서 활용 사례 정리) / 보류한 7번

## 남은 계획
### 1단계 마무리
1. `pip install -r requirements.txt` 후 `python scripts/fetch_wikidata.py` 실행·검증 → `python scripts/build.py`

### 2단계: API 만들기 (Cloudflare Workers, 무료 플랜)
4. 증류소 정보 API
   - `GET /api/distilleries?region=islay` 목록 (region 필터 선택)
   - `GET /api/distilleries/:id` 상세
5. 취향 추천 API (12차원 맛 벡터의 코사인 유사도)
   - `GET /api/recommend?like=laphroaig&limit=3`
   - `GET /api/recommend?smoky=4&sweetness=1` (지정하지 않은 항목은 0 또는 평균으로 처리 — 방식을 사용자와 정할 것)
   - 응답에 유사도 점수와 "왜 비슷한지"(공통으로 높은 맛 항목) 포함
6. 경매 시세 연결: `GET /api/distilleries/:id/price`
   - Whisky Hunter 공개 API(`https://whiskyhunter.net/api/distillery_data/{slug}/`, 키 불필요, 금액은 GBP)를 대신 호출
   - Whisky Hunter slug와 우리 id 대응표 필요 (`/api/distilleries_info/`로 확인)
   - Cache API 등으로 하루 캐시
7. (선택) 국내 수입 통계: 관세청 품목별 국가별 수출입실적 API (공공데이터포털, HS 2208.30, XML→JSON)
   - 인증키는 `wrangler secret put`으로만 저장, 코드·저장소에 절대 넣지 않음

공통: CORS 헤더 허용, JSON 응답, 잘못된 id는 404, 잘못된 파라미터는 400.
데이터는 `data/distilleries.json`을 Worker에 import해서 사용.

### 3단계: 활용
8. GitHub Pages 웹 화면: 맛 슬라이더 → 추천, 증류소 상세(맛 레이더 차트 + 시세), 증류소 지도
9. 이후 실제 시음 시작 시: 구글 시트 + Apps Script 시음노트 API를 붙여 "내 별점 기준 추천"(`/api/recommend/me`) 확장
10. 만든 과정을 보고서 활용 사례 장으로 정리

## 작업 원칙
- 한 번에 한 단계씩 진행하고, 끝날 때마다 실행해서 결과를 보여 줄 것
- 잘 동작할 때마다 git 커밋
- API 키·토큰은 환경변수/시크릿에만 저장, `.gitignore`에 `.env`, `.dev.vars` 포함
- 공개 배포 시 데이터 출처 표기 유지 (README 참고)
