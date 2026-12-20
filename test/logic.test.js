// 실행: npm test  (Node 내장 테스트 도구 사용)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { listDistilleries, getDistillery, recommend, ApiError } from "../src/logic.js";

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
