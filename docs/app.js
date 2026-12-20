// 위스키 맛 지도 — 화면 동작
// 데이터는 모두 우리가 배포한 Cloudflare Worker API에서 가져온다.
const API = "https://whisky-api.whisky-api.workers.dev";

const state = {
  flavors: {},      // { smoky: "스모키(피트)", ... }
  list: [],         // 증류소 86곳
  byId: {},         // id → 증류소
  selected: null,   // 상세에 보이는 증류소 id
  compare: "",      // 비교 대상 id ("" = 없음)
  months: 12,
  priceCache: {},   // "id:months" → 응답 (같은 요청 반복 방지)
};

// ---------- 공통 도우미 ----------

async function api(path) {
  const res = await fetch(API + path);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

// 데이터 속 글자를 HTML로 넣을 때 태그로 해석되지 않게 바꿔 준다
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const $ = (sel) => document.querySelector(sel);
const shortFlavor = (k) => state.flavors[k].split("(")[0]; // "스모키(피트)" → "스모키"
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const gbp = (n) => "£" + Math.round(n).toLocaleString("en-GB");
const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, parent) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (parent) parent.appendChild(el);
  return el;
}

// 마우스를 올렸을 때 뜨는 값 상자
const tip = {
  show(html, x, y) {
    const t = $("#tooltip");
    t.innerHTML = html;
    t.hidden = false;
    const r = t.getBoundingClientRect();
    const left = Math.min(x + 14, window.innerWidth - r.width - 8);
    const top = y + 14 + r.height > window.innerHeight ? y - r.height - 10 : y + 14;
    t.style.left = `${Math.max(8, left)}px`;
    t.style.top = `${top}px`;
  },
  hide() { $("#tooltip").hidden = true; },
};

function fillSelect(select, items, { keepFirst = false } = {}) {
  if (!keepFirst) select.innerHTML = "";
  for (const d of items) {
    const o = document.createElement("option");
    o.value = d.id;
    o.textContent = `${d.name_ko} (${d.name})`;
    select.appendChild(o);
  }
}

// ---------- 1. 추천 ----------

function buildSliders() {
  const box = $("#sliders");
  for (const [key, name] of Object.entries(state.flavors)) {
    const row = document.createElement("div");
    row.className = "slider-row";
    row.innerHTML = `
      <input type="checkbox" id="use-${key}" aria-label="${esc(name)} 포함">
      <label for="use-${key}">${esc(name.split("(")[0])}</label>
      <input type="range" min="0" max="4" step="1" value="2" name="${key}" disabled aria-label="${esc(name)} 강도">
      <span class="val">2</span>`;
    const check = row.querySelector("input[type=checkbox]");
    const range = row.querySelector("input[type=range]");
    const val = row.querySelector(".val");
    check.addEventListener("change", () => {
      range.disabled = !check.checked;
      row.classList.toggle("on", check.checked);
      $("#btn-flavor").disabled = !box.querySelector("input[type=checkbox]:checked");
    });
    range.addEventListener("input", () => { val.textContent = range.value; });
    box.appendChild(row);
  }
}

function setTab(which) {
  const isFlavor = which === "flavor";
  $("#tab-flavor").setAttribute("aria-selected", isFlavor);
  $("#tab-like").setAttribute("aria-selected", !isFlavor);
  $("#form-flavor").hidden = !isFlavor;
  $("#form-like").hidden = isFlavor;
}

async function runRecommend(query, compareBase) {
  const box = $("#results");
  box.style.opacity = 0.5; // 이전 결과를 흐리게 유지 (화면이 덜컹거리지 않게)
  try {
    const r = await api("/api/recommend?" + query);
    renderResults(r, compareBase);
  } catch (e) {
    box.innerHTML = `<p class="error">추천을 불러오지 못했습니다: ${esc(e.message)}</p>`;
  } finally {
    box.style.opacity = 1;
  }
}

function renderResults(r, compareBase) {
  const box = $("#results");
  const title = r.mode === "like"
    ? `<b>${esc(r.base.name_ko)}</b>와(과) 맛의 균형이 비슷한 곳`
    : `요청한 맛(${Object.entries(r.base.flavors).map(([k, v]) => `${esc(shortFlavor(k))} ${v}`).join(", ")})에 가까운 곳`;
  const chipNote = r.mode === "like" ? "칩: 공통으로 강한 맛 (기준 → 이곳)" : "칩: 요청과 1점 이내로 맞는 맛 (요청 → 이곳)";

  box.innerHTML = `<p class="hint">${title}<br><span class="small">${chipNote}</span></p>`;
  r.results.forEach((d, i) => {
    const pct = Math.round(d.similarity * 100);
    const chips = d.reasons.map((x) =>
      `<span class="chip">${esc(shortFlavor(x.flavor))} ${x.base ?? x.requested} → ${x.match}</span>`).join("");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "result";
    btn.dataset.id = d.id;
    btn.innerHTML = `
      <div class="top"><span class="name">${i + 1}. ${esc(d.name_ko)} <span class="muted">${esc(d.name)}</span></span>
        <span class="score">유사도 ${pct}%</span></div>
      <div class="meter" aria-hidden="true"><span style="width:${pct}%"></span></div>
      <div class="muted small">${esc(d.region_ko)}</div>
      <div class="chips">${chips || '<span class="chip">공통으로 강한 맛 없음</span>'}</div>`;
    btn.addEventListener("click", () => showDetail(d.id, compareBase ?? ""));
    box.appendChild(btn);
  });
  markActiveResult();
}

function markActiveResult() {
  document.querySelectorAll(".result").forEach((b) => b.classList.toggle("active", b.dataset.id === state.selected));
}

// ---------- 2. 상세: 레이더 차트 ----------

function renderRadar() {
  const keys = Object.keys(state.flavors);
  const main = state.byId[state.selected];
  const comp = state.compare ? state.byId[state.compare] : null;
  const size = 440, c = size / 2, max = 4;
  // 좁은 화면에서는 차트가 줄어드는 만큼 글자를 키워 실제 크기를 유지 (대신 반지름을 줄여 글자 자리 확보)
  const shrink = size / Math.min(size, $("#radar").clientWidth || size);
  const fs = (px) => Math.min(px * shrink, px * 1.7);
  const R = shrink > 1.3 ? 115 : 140;
  const angle = (i) => (-90 + (360 / keys.length) * i) * (Math.PI / 180);
  const pt = (i, v) => [c + Math.cos(angle(i)) * (R * v) / max, c + Math.sin(angle(i)) * (R * v) / max];

  const svg = svgEl("svg", { viewBox: `0 0 ${size} ${size}`, role: "img",
    "aria-label": `${main.name_ko} 맛 프로필 레이더 차트${comp ? `, ${comp.name_ko}와 비교` : ""}` });

  // 눈금 (1~4점 동심 다각형) + 축 선: 옅은 실선
  for (let lv = 1; lv <= max; lv++) {
    svgEl("polygon", { points: keys.map((_, i) => pt(i, lv).join(",")).join(" "),
      fill: "none", stroke: cssVar(lv === max ? "--axis" : "--grid"), "stroke-width": 1 }, svg);
  }
  keys.forEach((_, i) => {
    const [x, y] = pt(i, max);
    svgEl("line", { x1: c, y1: c, x2: x, y2: y, stroke: cssVar("--grid"), "stroke-width": 1 }, svg);
  });
  // 눈금 숫자: 첫 두 축 사이(데이터 점과 겹치지 않는 자리)에 표시
  const mid = angle(0) + Math.PI / keys.length;
  for (let lv = 1; lv <= max; lv++) {
    const r = (R * lv) / max;
    const t = svgEl("text", { x: c + Math.cos(mid) * r + 2, y: c + Math.sin(mid) * r - 2,
      "font-size": fs(10), fill: cssVar("--text-2") }, svg);
    t.textContent = lv;
  }
  // 축 이름
  keys.forEach((k, i) => {
    const [x, y] = pt(i, max + 0.55);
    const cos = Math.cos(angle(i));
    const t = svgEl("text", { x, y: y + 4, "font-size": fs(12), fill: cssVar("--text-2"),
      "text-anchor": Math.abs(cos) < 0.2 ? "middle" : cos > 0 ? "start" : "end" }, svg);
    t.textContent = shortFlavor(k);
  });

  // 시리즈: 비교 대상(주황)을 먼저 그려 선택한 증류소(파랑)가 위에 오게 함
  const series = [];
  if (comp) series.push({ d: comp, color: cssVar("--series-2") });
  series.push({ d: main, color: cssVar("--series-1") });
  for (const { d, color } of series) {
    const pts = keys.map((k, i) => pt(i, d.flavors[k]));
    svgEl("polygon", { points: pts.map((p) => p.join(",")).join(" "), fill: color, "fill-opacity": 0.14,
      stroke: color, "stroke-width": 2, "stroke-linejoin": "round" }, svg);
    pts.forEach(([x, y]) =>
      svgEl("circle", { cx: x, cy: y, r: 4, fill: color, stroke: cssVar("--surface"), "stroke-width": 2 }, svg));
  }

  // 마우스 감지용 투명 원 (점보다 크게 해서 맞추기 쉽게)
  keys.forEach((k, i) => {
    const [x, y] = pt(i, Math.max(main.flavors[k], comp ? comp.flavors[k] : 0, 0.5));
    const hit = svgEl("circle", { cx: x, cy: y, r: 14, fill: "transparent" }, svg);
    hit.addEventListener("pointermove", (e) => {
      let html = `<b>${esc(state.flavors[k])}</b><br>${esc(main.name_ko)} <span class="t-num">${main.flavors[k]}</span>`;
      if (comp) html += `<br>${esc(comp.name_ko)} <span class="t-num">${comp.flavors[k]}</span>`;
      tip.show(html, e.clientX, e.clientY);
    });
    hit.addEventListener("pointerleave", tip.hide);
  });

  $("#radar").replaceChildren(svg);

  // 범례: 두 곳을 비교할 때만 (하나면 제목이 곧 이름)
  $("#radar-legend").innerHTML = comp
    ? series.slice().reverse().map(({ d, color }) =>
        `<span><span class="swatch" style="background:${color}"></span>${esc(d.name_ko)}</span>`).join("")
    : "";

  // 표로 보기 (차트를 못 보는 경우에도 값을 읽을 수 있게)
  $("#flavor-table").innerHTML = `<table>
    <thead><tr><th>맛</th><th class="num">${esc(main.name_ko)}</th>${comp ? `<th class="num">${esc(comp.name_ko)}</th>` : ""}</tr></thead>
    <tbody>${keys.map((k) => `<tr><td>${esc(state.flavors[k])}</td><td class="num">${main.flavors[k]}</td>${
      comp ? `<td class="num">${comp.flavors[k]}</td>` : ""}</tr>`).join("")}</tbody></table>`;
}

// ---------- 2. 상세: 기본 정보 ----------

function renderInfo() {
  const d = state.byId[state.selected];
  const facts = [
    `지역 ${esc(d.region_ko)}`,
    d.founded ? `설립 ${d.founded}년` : null,
    d.owner ? `소유 ${esc(d.owner)}` : null,
  ].filter(Boolean);
  $("#detail-info").innerHTML = `
    <p class="detail-name">${esc(d.name_ko)}<span class="en">${esc(d.name)}</span></p>
    <div class="facts">${facts.map((f) => `<span>${f}</span>`).join("")}</div>
    <p>${esc(d.description_ko)}</p>`;
}

// ---------- 2. 상세: 경매 시세 ----------

async function renderPrice() {
  const id = state.selected, months = state.months;
  const box = $("#price");
  const key = `${id}:${months}`;
  box.style.opacity = 0.5;
  try {
    const p = state.priceCache[key] ?? (state.priceCache[key] = await api(`/api/distilleries/${id}/price?months=${months}`));
    if (state.selected !== id || state.months !== months) return; // 그 사이 다른 증류소를 골랐으면 버림
    drawPrice(p);
  } catch (e) {
    box.innerHTML = `<p class="error">시세를 불러오지 못했습니다: ${esc(e.message)}</p>`;
  } finally {
    box.style.opacity = 1;
  }
}

// 축 눈금을 보기 좋은 숫자(1, 2, 2.5, 5 × 10ⁿ)로 맞춘다
function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw);
}

function drawPrice(p) {
  const box = $("#price");
  if (!p.summary) { box.innerHTML = `<p class="note">${esc(p.note)}</p>`; return; }
  const s = p.summary;
  const data = [...p.monthly].reverse(); // 왼쪽이 과거, 오른쪽이 최근

  box.innerHTML = `
    <div class="tiles">
      <div class="tile"><div class="label">병당 평균 낙찰가</div><div class="value">${gbp(s.mean_per_lot)}</div></div>
      <div class="tile"><div class="label">낙찰된 병 수</div><div class="value">${s.lots.toLocaleString()}</div></div>
      <div class="tile"><div class="label">최고 낙찰가</div><div class="value">${gbp(s.max)}</div></div>
    </div>
    <p class="note">기간 ${esc(s.period)} · 아래 그래프는 월별 평균 낙찰가</p>
    <div id="price-chart"></div>
    <p class="note">${esc(p.note)}</p>
    <details><summary>월별 표로 보기</summary>
      <table><thead><tr><th>월</th><th class="num">병 수</th><th class="num">평균</th><th class="num">최저</th><th class="num">최고</th></tr></thead>
      <tbody>${p.monthly.map((m) => `<tr><td>${m.month}</td><td class="num">${m.lots}</td><td class="num">${gbp(m.mean)}</td>
        <td class="num">${gbp(m.min)}</td><td class="num">${gbp(m.max)}</td></tr>`).join("")}</tbody></table>
    </details>`;

  // 그래프 폭을 실제 화면 폭에 맞춰 그려서 글자가 작아지지 않게 함
  const W = Math.max(300, Math.min(640, $("#price-chart").clientWidth || 560));
  const H = 220, m = { l: 56, r: 28, t: 12, b: 28 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const step = niceStep(Math.max(...data.map((d) => d.mean)) / 4);
  const yMax = step * Math.ceil(Math.max(...data.map((d) => d.mean)) / step);
  const x = (i) => m.l + (data.length === 1 ? iw / 2 : (iw * i) / (data.length - 1));
  const y = (v) => m.t + ih - (ih * v) / yMax;

  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
    "aria-label": `월별 평균 낙찰가 꺾은선 그래프, ${s.period}` });

  // 가로 눈금선과 금액
  for (let v = 0; v <= yMax + 1e-9; v += step) {
    svgEl("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v),
      stroke: cssVar(v === 0 ? "--axis" : "--grid"), "stroke-width": 1 }, svg);
    const t = svgEl("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end", "font-size": 11,
      fill: cssVar("--text-2"), style: "font-variant-numeric: tabular-nums" }, svg);
    t.textContent = gbp(v);
  }
  // 아래쪽 월 이름 (최대 6개 정도만)
  const every = Math.max(1, Math.ceil(data.length / Math.max(3, Math.floor(iw / 80)))); // 라벨 하나에 약 80px
  data.forEach((d, i) => {
    if ((data.length - 1 - i) % every !== 0) return; // 가장 최근 월은 항상 표시
    // 맨 오른쪽 이름은 잘리지 않게 오른쪽 끝에 맞춤
    const t = svgEl("text", { x: x(i), y: H - 8, "text-anchor": i === data.length - 1 && data.length > 1 ? "end" : "middle",
      "font-size": 11, fill: cssVar("--text-2") }, svg);
    t.textContent = d.month;
  });

  const color = cssVar("--series-1");
  svgEl("path", { d: data.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(d.mean)}`).join(""),
    fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
  // 가장 최근 값 표시 (끝점 하나만 숫자로)
  const last = data.length - 1;
  svgEl("circle", { cx: x(last), cy: y(data[last].mean), r: 4, fill: color, stroke: cssVar("--surface"), "stroke-width": 2 }, svg);

  // 마우스 위치의 월을 보여 주는 세로선 + 점
  const cross = svgEl("line", { y1: m.t, y2: m.t + ih, stroke: cssVar("--axis"), "stroke-width": 1, visibility: "hidden" }, svg);
  const dot = svgEl("circle", { r: 5, fill: color, stroke: cssVar("--surface"), "stroke-width": 2, visibility: "hidden" }, svg);
  const overlay = svgEl("rect", { x: m.l, y: m.t, width: iw, height: ih, fill: "transparent" }, svg);
  overlay.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(last, Math.round(((px - m.l) / iw) * last)));
    const d = data[i];
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(d.mean)); dot.setAttribute("visibility", "visible");
    tip.show(`<b>${d.month}</b><br>평균 <span class="t-num">${gbp(d.mean)}</span><br>병 수 <span class="t-num">${d.lots}</span> · 최고 <span class="t-num">${gbp(d.max)}</span>`, e.clientX, e.clientY);
  });
  overlay.addEventListener("pointerleave", () => {
    cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); tip.hide();
  });

  $("#price-chart").replaceChildren(svg);
}

// ---------- 3. 지도 ----------

const map = { leaflet: null, markers: {} };

function buildMap() {
  map.leaflet = L.map("map", { scrollWheelZoom: false });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map.leaflet);

  for (const d of state.list) {
    if (!d.location) continue;
    const mk = L.circleMarker([d.location.lat, d.location.lng], { weight: 2, fillOpacity: 1 });
    const pop = document.createElement("div");
    pop.innerHTML = `<b>${esc(d.name_ko)}</b> ${esc(d.name)}<br><span>${esc(d.region_ko)}</span><br>`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "상세 보기";
    btn.addEventListener("click", () => { showDetail(d.id, state.compare); $("#detail").scrollIntoView({ behavior: "smooth" }); });
    pop.appendChild(btn);
    mk.bindPopup(pop);
    mk.bindTooltip(d.name_ko);
    map.markers[d.id] = mk;
  }
  filterMap("");
}

function styleMarkers() {
  for (const [id, mk] of Object.entries(map.markers)) {
    const sel = id === state.selected;
    mk.setStyle({ radius: sel ? 9 : 6, color: cssVar("--surface"),
      fillColor: cssVar(sel ? "--series-2" : "--series-1") });
    if (sel) mk.bringToFront();
  }
}

function filterMap(region) {
  const shown = [];
  for (const d of state.list) {
    const mk = map.markers[d.id];
    if (!mk) continue;
    if (!region || d.region === region) { mk.addTo(map.leaflet); shown.push(mk.getLatLng()); }
    else mk.remove();
  }
  if (shown.length) map.leaflet.fitBounds(L.latLngBounds(shown), { padding: [30, 30], maxZoom: 10 });
  styleMarkers();
}

// ---------- 상세 화면 전환 ----------

function showDetail(id, compare = "") {
  if (!state.byId[id]) return;
  state.selected = id;
  state.compare = compare && compare !== id ? compare : "";
  $("#detail-select").value = id;
  $("#compare-select").value = state.compare;
  history.replaceState(null, "", "#" + id); // 주소 끝에 #laphroaig 처럼 남겨 공유할 수 있게
  renderInfo();
  renderRadar();
  renderPrice();
  styleMarkers();
  markActiveResult();
}

// ---------- 시작 ----------

async function init() {
  $("#api-link").href = API + "/api";
  $("#api-link").textContent = API;
  try {
    const [index, all] = await Promise.all([api("/api"), api("/api/distilleries")]);
    state.flavors = index.flavors;
    state.list = all.distilleries.slice().sort((a, b) => a.name_ko.localeCompare(b.name_ko, "ko"));
    for (const d of state.list) state.byId[d.id] = d;
  } catch (e) {
    $("main").insertAdjacentHTML("afterbegin", `<p class="card error">API에 연결하지 못했습니다: ${esc(e.message)}</p>`);
    return;
  }

  buildSliders();
  fillSelect($("#like-select"), state.list);
  fillSelect($("#detail-select"), state.list);
  fillSelect($("#compare-select"), state.list, { keepFirst: true });
  const regions = [...new Map(state.list.map((d) => [d.region, d.region_ko])).entries()].sort((a, b) => a[1].localeCompare(b[1], "ko"));
  for (const [r, ko] of regions) $("#region-select").insertAdjacentHTML("beforeend", `<option value="${esc(r)}">${esc(ko)}</option>`);

  // 이벤트 연결
  $("#tab-flavor").addEventListener("click", () => setTab("flavor"));
  $("#tab-like").addEventListener("click", () => setTab("like"));
  $("#form-flavor").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = new URLSearchParams({ limit: e.target.limit.value });
    e.target.querySelectorAll(".slider-row").forEach((row) => {
      const range = row.querySelector("input[type=range]");
      if (!range.disabled) q.set(range.name, range.value);
    });
    runRecommend(q.toString());
  });
  $("#form-like").addEventListener("submit", (e) => {
    e.preventDefault();
    const like = e.target.like.value;
    runRecommend(new URLSearchParams({ like, limit: e.target.limit.value }).toString(), like);
  });
  $("#detail-select").addEventListener("change", (e) => showDetail(e.target.value, state.compare));
  $("#compare-select").addEventListener("change", (e) => showDetail(state.selected, e.target.value));
  $("#months-select").addEventListener("change", (e) => { state.months = Number(e.target.value); renderPrice(); });
  $("#region-select").addEventListener("change", (e) => filterMap(e.target.value));

  $("#like-select").value = "laphroaig";
  buildMap();

  // 주소에 #id가 있으면 그 증류소부터, 없으면 라프로익
  const start = decodeURIComponent(location.hash.slice(1));
  showDetail(state.byId[start] ? start : "laphroaig");

  // 화면 크기가 바뀌면 (멈춘 뒤 0.2초 후) 차트를 다시 그림 — 시세는 저장해 둔 응답을 재사용
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { renderRadar(); renderPrice(); }, 200);
  });

  // 다크/라이트 모드가 바뀌면 차트 색을 다시 칠함
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => showDetail(state.selected, state.compare));
}

init();
