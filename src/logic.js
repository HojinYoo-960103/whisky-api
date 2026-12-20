// 위스키 API의 핵심 계산 로직 (Worker·테스트 양쪽에서 같이 사용)
// 데이터(data/distilleries.json)를 인자로 받기 때문에 Node 테스트에서도 그대로 돌릴 수 있다.

export const FLAVOR_MIN = 0;
export const FLAVOR_MAX = 4;

// 잘못된 요청을 표현하는 오류. index.js에서 status 값으로 HTTP 응답 코드를 정한다.
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- 증류소 정보 ----------

export function listDistilleries(data, region) {
  const all = data.distilleries;
  if (region === undefined || region === null) return all;
  const regions = [...new Set(all.map((d) => d.region))].sort();
  const r = region.toLowerCase();
  if (!regions.includes(r)) {
    throw new ApiError(400, `알 수 없는 region입니다: '${region}'. 가능한 값: ${regions.join(", ")}`);
  }
  return all.filter((d) => d.region === r);
}

export function getDistillery(data, id) {
  const d = data.distilleries.find((x) => x.id === id.toLowerCase());
  if (!d) throw new ApiError(404, `증류소를 찾을 수 없습니다: '${id}'`);
  return d;
}

// ---------- 추천 ----------

// 12차원 코사인 유사도: 두 맛 벡터의 '방향(맛의 균형)'이 얼마나 같은지 (0~1)
function cosine(a, b, keys) {
  let dot = 0, na = 0, nb = 0;
  for (const k of keys) {
    dot += a[k] * b[k];
    na += a[k] * a[k];
    nb += b[k] * b[k];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

// 지정한 항목만의 거리 기반 유사도: 완전히 같으면 1, 가능한 최대 거리면 0
// (코사인은 항목이 1~2개일 때 크기를 무시해서 smoky=1과 smoky=4를 똑같이 취급하므로 쓰지 않음)
function distanceSimilarity(target, flavors, keys) {
  let sum = 0;
  for (const k of keys) sum += (target[k] - flavors[k]) ** 2;
  const maxDist = (FLAVOR_MAX - FLAVOR_MIN) * Math.sqrt(keys.length);
  return 1 - Math.sqrt(sum) / maxDist;
}

const round3 = (x) => Math.round(x * 1000) / 1000;

function parseLimit(raw) {
  if (raw === undefined || raw === null) return 3;
  if (!/^\d+$/.test(raw)) throw new ApiError(400, "limit은 1~20 사이의 정수여야 합니다.");
  const n = Number(raw);
  if (n < 1 || n > 20) throw new ApiError(400, "limit은 1~20 사이의 정수여야 합니다.");
  return n;
}

// params: URLSearchParams 같은 { key: value } 객체
export function recommend(data, params) {
  const flavorNames = data.meta.flavors; // { smoky: "스모키(피트)", ... }
  const flavorKeys = Object.keys(flavorNames);
  const allowed = new Set(["like", "limit", ...flavorKeys]);

  // 오타(예: smokey=4)를 조용히 무시하면 엉뚱한 결과가 나오므로 400으로 알려 준다
  const unknown = Object.keys(params).filter((k) => !allowed.has(k));
  if (unknown.length) {
    throw new ApiError(400, `알 수 없는 파라미터: ${unknown.join(", ")}. 맛 항목: ${flavorKeys.join(", ")}`);
  }

  const limit = parseLimit(params.limit);
  const given = flavorKeys.filter((k) => params[k] !== undefined);

  if (params.like !== undefined && given.length) {
    throw new ApiError(400, "like와 맛 항목은 함께 쓸 수 없습니다. 둘 중 하나만 지정하세요.");
  }

  let mode, base, keys, scoreFn, reasonsFn, exclude;

  if (params.like !== undefined) {
    // 모드 1: 특정 증류소와 맛이 비슷한 곳 (12개 항목 코사인 유사도)
    base = getDistillery(data, params.like);
    mode = "like";
    keys = flavorKeys;
    exclude = base.id;
    scoreFn = (d) => cosine(base.flavors, d.flavors, keys);
    // 이유: 둘 다 2점 이상인 맛 항목 (공통으로 강한 맛), 강한 순으로 최대 3개
    reasonsFn = (d) =>
      keys
        .filter((k) => base.flavors[k] >= 2 && d.flavors[k] >= 2)
        .sort((a, b) => Math.min(base.flavors[b], d.flavors[b]) - Math.min(base.flavors[a], d.flavors[a]))
        .slice(0, 3)
        .map((k) => ({ flavor: k, name_ko: flavorNames[k], base: base.flavors[k], match: d.flavors[k] }));
  } else if (given.length) {
    // 모드 2: 맛 점수로 찾기 (지정한 항목만 비교)
    const target = {};
    for (const k of given) {
      const v = params[k];
      if (!/^\d+(\.\d+)?$/.test(v) || Number(v) > FLAVOR_MAX) {
        throw new ApiError(400, `${k} 값은 ${FLAVOR_MIN}~${FLAVOR_MAX} 사이의 숫자여야 합니다. (받은 값: '${v}')`);
      }
      target[k] = Number(v);
    }
    mode = "flavors";
    base = target;
    keys = given;
    exclude = null;
    scoreFn = (d) => distanceSimilarity(target, d.flavors, keys);
    // 이유: 요청 값과 1점 이내로 가까운 항목
    reasonsFn = (d) =>
      keys
        .filter((k) => Math.abs(target[k] - d.flavors[k]) <= 1)
        .map((k) => ({ flavor: k, name_ko: flavorNames[k], requested: target[k], match: d.flavors[k] }));
  } else {
    throw new ApiError(400, "like=증류소id 또는 맛 항목(예: smoky=4)을 하나 이상 지정하세요.");
  }

  const results = data.distilleries
    .filter((d) => d.id !== exclude)
    .map((d) => ({ d, score: scoreFn(d) }))
    // 점수가 같으면 id 순으로 정렬해 항상 같은 결과가 나오게 함
    .sort((a, b) => b.score - a.score || a.d.id.localeCompare(b.d.id))
    .slice(0, limit)
    .map(({ d, score }) => ({
      id: d.id,
      name: d.name,
      name_ko: d.name_ko,
      region: d.region,
      region_ko: d.region_ko,
      similarity: round3(score),
      reasons: reasonsFn(d),
      flavors: d.flavors,
    }));

  return {
    mode,
    method: mode === "like" ? "cosine (12개 맛 항목)" : `distance (지정 항목: ${keys.join(", ")})`,
    base: mode === "like" ? { id: base.id, name: base.name, name_ko: base.name_ko, flavors: base.flavors } : { flavors: base },
    count: results.length,
    results,
  };
}
