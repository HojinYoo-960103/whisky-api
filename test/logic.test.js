// 실행: npm test  (Node 내장 테스트 도구 사용)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { listDistilleries, getDistillery, recommend, ApiError, parseMonths, summarizePrice } from "../src/logic.js";

const data = JSON.parse(readFileSync(new URL("../data/distilleries.json", import.meta.url), "utf-8"));

// 지정한 상태 코드의 ApiError가 나는지 확인하는 도우미
const throwsStatus = (fn, status) =>
  assert.throws(fn, (e) => e instanceof ApiError && e.status === status);

test("목록: 전체 86개, 지역 필터", () => {
  assert.equal(listDistilleries(data).length, 86);
  const islay = listDistilleries(data, "Islay");
  assert.equal(islay.length, 7);
  assert.ok(islay.every((d) => d.region === "islay"));
  throwsStatus(() => listDistilleries(data, "tokyo"), 400);
});

test("상세: 있는 id / 없는 id", () => {
  assert.equal(getDistillery(data, "laphroaig").name_ko, "라프로익");
  throwsStatus(() => getDistillery(data, "nope"), 404);
});

test("like 추천: 자기 자신 제외, 유사도 내림차순, limit", () => {
  const r = recommend(data, { like: "laphroaig", limit: "5" });
  assert.equal(r.results.length, 5);
  assert.ok(r.results.every((x) => x.id !== "laphroaig"));
  for (let i = 1; i < r.results.length; i++) {
    assert.ok(r.results[i - 1].similarity >= r.results[i].similarity);
  }
  // 라프로익과 가장 비슷한 곳은 아일라의 피트 강한 증류소여야 자연스럽다
  assert.equal(r.results[0].region, "islay");
});

test("맛 추천: 지정한 항목만 비교, 크기도 반영", () => {
  const r = recommend(data, { smoky: "4" });
  // smoky=4 하나만 주면 스모키 4점인 곳이 1위 (코사인이었다면 1점짜리도 1.0이 됨)
  assert.equal(r.results[0].flavors.smoky, 4);
  assert.equal(r.results[0].similarity, 1);
  assert.deepEqual(Object.keys(r.base.flavors), ["smoky"]);
});

test("잘못된 파라미터는 400", () => {
  throwsStatus(() => recommend(data, {}), 400);
  throwsStatus(() => recommend(data, { smokey: "4" }), 400); // 오타
  throwsStatus(() => recommend(data, { smoky: "5" }), 400); // 범위 밖
  throwsStatus(() => recommend(data, { smoky: "abc" }), 400);
  throwsStatus(() => recommend(data, { like: "laphroaig", smoky: "4" }), 400);
  throwsStatus(() => recommend(data, { like: "laphroaig", limit: "0" }), 400);
  throwsStatus(() => recommend(data, { like: "nope" }), 404);
});

test("시세: 최근 N개월만, 최신 월이 먼저, 병당 평균은 총액÷병 수", () => {
  const rows = [
    { dt: "2024-09-01", winning_bid_mean: 100, winning_bid_min: 10, winning_bid_max: 500, trading_volume: 1000, lots_count: 10 },
    { dt: "2024-11-01", winning_bid_mean: 300, winning_bid_min: 20, winning_bid_max: 900, trading_volume: 300, lots_count: 1 },
    { dt: "2024-10-01", winning_bid_mean: 200, winning_bid_min: 5, winning_bid_max: 700, trading_volume: 2000, lots_count: 10 },
  ];
  const { summary, monthly } = summarizePrice(rows, 2);
  assert.deepEqual(monthly.map((m) => m.month), ["2024-11", "2024-10"]);
  assert.equal(summary.period, "2024-10 ~ 2024-11");
  assert.equal(summary.lots, 11);
  assert.equal(summary.mean_per_lot, 209.09); // 2300 / 11
  assert.equal(summary.max, 900);
  assert.deepEqual(summarizePrice([], 12), { summary: null, monthly: [] });
});

test("시세: months 검증", () => {
  assert.equal(parseMonths(undefined), 12);
  assert.equal(parseMonths("24"), 24);
  for (const bad of ["0", "241", "abc", "1.5"]) throwsStatus(() => parseMonths(bad), 400);
});

test("시세 대응표: 86개 증류소 모두 slug가 있음", () => {
  const slugs = JSON.parse(readFileSync(new URL("../data/whiskyhunter_slugs.json", import.meta.url), "utf-8"));
  assert.ok(data.distilleries.every((d) => slugs[d.id]));
});
