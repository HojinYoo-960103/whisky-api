// Cloudflare Worker 진입점: URL 경로를 보고 알맞은 기능으로 연결(라우팅)한다.
import data from "../data/distilleries.json";
import { ApiError, listDistilleries, getDistillery, recommend } from "./logic.js";

// 다른 사이트(예: GitHub Pages 웹 화면)의 브라우저에서도 호출할 수 있게 허용하는 CORS 헤더
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS },
  });
}

// 첫 화면: 어떤 주소가 있는지 + 데이터 출처 (출처 표기 유지)
function index() {
  return {
    name: "위스키 정보·추천 API",
    endpoints: {
      "GET /api/distilleries": "증류소 목록 (?region=islay 로 지역 필터)",
      "GET /api/distilleries/:id": "증류소 상세 (예: /api/distilleries/laphroaig)",
      "GET /api/recommend?like=:id&limit=3": "비슷한 증류소 추천 (12개 맛 항목 코사인 유사도)",
      "GET /api/recommend?smoky=4&sweetness=1": "맛 점수로 추천 (지정한 항목만 비교)",
    },
    flavors: data.meta.flavors,
    flavor_scale: data.meta.flavor_scale,
    sources: data.meta.sources,
    notes: data.meta.notes,
  };
}

function route(url) {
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

  if (path === "/api/recommend") return recommend(data, params);

  throw new ApiError(404, `없는 주소입니다: ${url.pathname}`);
}

export default {
  async fetch(request) {
    // 브라우저가 CORS 확인용으로 먼저 보내는 요청
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (request.method !== "GET") return json({ error: "GET 요청만 지원합니다." }, 405);

    try {
      return json(route(new URL(request.url)));
    } catch (e) {
      if (e instanceof ApiError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "서버 내부 오류" }, 500);
    }
  },
};
