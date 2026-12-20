// Cloudflare Worker 진입점: URL 경로를 보고 알맞은 기능으로 연결(라우팅)한다.
import data from "../data/distilleries.json";
import whiskyHunterSlugs from "../data/whiskyhunter_slugs.json";
import { ApiError, listDistilleries, getDistillery, recommend, parseMonths, summarizePrice } from "./logic.js";

const WH_API = "https://whiskyhunter.net/api/distillery_data";
const ONE_DAY = 60 * 60 * 24;

// 다른 사이트(예: GitHub Pages 웹 화면)의 브라우저에서도 호출할 수 있게 허용하는 CORS 헤더
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS, ...extraHeaders },
  });
}

// Whisky Hunter 월별 자료를 가져온다. 같은 증류소는 하루 동안 캐시에서 꺼내 쓴다.
// 반환: { rows, cache: "HIT" | "MISS" }
async function fetchWhiskyHunter(slug, ctx) {
  const url = `${WH_API}/${slug}/`;
  const cache = caches.default;
  const key = new Request(url);

  const cached = await cache.match(key);
  if (cached) return { rows: await cached.json(), cache: "HIT" };

  let res;
  try {
    res = await fetch(url, { headers: { "User-Agent": "whisky-api-study/0.1 (personal project)" } });
  } catch {
    throw new ApiError(502, "Whisky Hunter 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.");
  }
  if (res.status === 404) return { rows: [], cache: "MISS" };
  if (!res.ok) throw new ApiError(502, `Whisky Hunter 서버 오류 (HTTP ${res.status})`);

  const rows = await res.json();
  // 캐시에 저장 (응답을 먼저 보내고 저장은 뒤에서 마무리되도록 waitUntil 사용)
  const toCache = new Response(JSON.stringify(rows), {
    headers: { "Content-Type": "application/json", "Cache-Control": `max-age=${ONE_DAY}` },
  });
  ctx.waitUntil(cache.put(key, toCache));
  return { rows, cache: "MISS" };
}

async function price(id, params, ctx) {
  const d = getDistillery(data, id);
  const months = parseMonths(params.months);
  const slug = whiskyHunterSlugs[d.id];
  if (!slug) throw new ApiError(404, `'${d.id}'의 시세 자료가 없습니다.`);

  const { rows, cache } = await fetchWhiskyHunter(slug, ctx);
  const { summary, monthly } = summarizePrice(rows, months);
  const body = {
    id: d.id,
    name: d.name,
    name_ko: d.name_ko,
    currency: "GBP",
    source: `Whisky Hunter (https://whiskyhunter.net) 월별 경매 낙찰 통계, slug='${slug}'`,
    note: "병 하나가 아니라 이 증류소 이름으로 낙찰된 모든 병(숙성 연수·병입처 무관)의 월별 통계입니다. "
      + (monthly.length ? `가장 최근 자료는 ${monthly[0].month}입니다.` : "자료가 없습니다."),
    summary,
    monthly,
  };
  return { body, headers: { "X-Cache": cache } };
}

// 첫 화면: 어떤 주소가 있는지 + 데이터 출처 (출처 표기 유지)
function index() {
  return {
    name: "위스키 정보·추천 API",
    endpoints: {
      "GET /api/distilleries": "증류소 목록 (?region=islay 로 지역 필터)",
      "GET /api/distilleries/:id": "증류소 상세 (예: /api/distilleries/laphroaig)",
      "GET /api/distilleries/:id/price?months=12": "경매 시세 (Whisky Hunter 월별 낙찰 통계, GBP, 하루 캐시)",
      "GET /api/recommend?like=:id&limit=3": "비슷한 증류소 추천 (12개 맛 항목 코사인 유사도)",
      "GET /api/recommend?smoky=4&sweetness=1": "맛 점수로 추천 (지정한 항목만 비교)",
    },
    flavors: data.meta.flavors,
    flavor_scale: data.meta.flavor_scale,
    sources: [...data.meta.sources, "Whisky Hunter (https://whiskyhunter.net) — 경매 낙찰 통계"],
    notes: data.meta.notes,
  };
}

// 반환: 응답 본문(객체) 또는 { body, headers } (추가 헤더가 필요한 경우)
async function route(url, ctx) {
  // 끝의 '/'는 무시 (/api/distilleries/ 도 허용)
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const params = Object.fromEntries(url.searchParams);

  if (path === "/" || path === "/api") return index();

  if (path === "/api/distilleries") {
    const list = listDistilleries(data, params.region);
    return { count: list.length, distilleries: list };
  }

  const m = path.match(/^\/api\/distilleries\/([^/]+)$/);
  if (m) return getDistillery(data, decodeURIComponent(m[1]));

  const p = path.match(/^\/api\/distilleries\/([^/]+)\/price$/);
  if (p) return price(decodeURIComponent(p[1]), params, ctx);

  if (path === "/api/recommend") return recommend(data, params);

  throw new ApiError(404, `없는 주소입니다: ${url.pathname}`);
}

export default {
  async fetch(request, env, ctx) {
    // 브라우저가 CORS 확인용으로 먼저 보내는 요청
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (request.method !== "GET") return json({ error: "GET 요청만 지원합니다." }, 405);

    try {
      const result = await route(new URL(request.url), ctx);
      if (result && result.body !== undefined && result.headers) return json(result.body, 200, result.headers);
      return json(result);
    } catch (e) {
      if (e instanceof ApiError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "서버 내부 오류" }, 500);
    }
  },
};
