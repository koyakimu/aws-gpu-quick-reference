// ヘッダで選んだ「価格のリージョン」を持つ。比較表の価格列と計算ツールが参照する。
// 比較タブの「選択リージョンで提供のみ」(#only-in-region) もこのリージョンを基準に行を絞る。
import { REGIONS_FILE } from "./regions-data.js";
import { PRICING_META } from "./gpu-data.js";
import { parseCount, roundUsd, regionGroup } from "./format.js";
import { t } from "./i18n.js";

export const PRICE_REGION_EVENT = "price-region-changed";
export const STORAGE_KEY = "gpu-ref-price-region";

// data/instances.json の価格が us-east-1 基準なので、既定もそこに合わせる。
export const DEFAULT_PRICE_REGION = PRICING_META.pricingRegion || "us-east-1";

// テストから差し替えられるようにモジュール変数で持つ (import は再代入できないため)。
let regionsFile = REGIONS_FILE;

export function setRegionsFile(file) {
  regionsFile = file;
}

export function getRegionsFile() {
  return regionsFile;
}

function knownRegion(code) {
  if (!code) return false;
  return (regionsFile?.regions ?? []).some((region) => region.code === code);
}

let current = null;

function load() {
  let saved = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    saved = null; // localStorage が使えない環境でも既定で動く
  }
  return knownRegion(saved) ? saved : DEFAULT_PRICE_REGION;
}

export function getPriceRegion() {
  if (current == null) current = load();
  return current;
}

export function setPriceRegion(code) {
  current = code || DEFAULT_PRICE_REGION;
  try {
    localStorage.setItem(STORAGE_KEY, current);
  } catch {
    // 保存できなくても選択自体は効かせる
  }
  document.dispatchEvent(new CustomEvent(PRICE_REGION_EVENT, { detail: { region: current } }));
}

// regions.json の prices から 1 行分を引く。od はインスタンス単位、cb は GPU 1 枚あたり。
export function getRegionPrices(size, region = getPriceRegion()) {
  const entry = regionsFile?.prices?.[size]?.[region];
  return { od: entry?.od ?? null, cb: entry?.cb ?? null };
}

// 選んだリージョンでの提供状況: "od" / "cb" / "both" / null (提供なし)。
// regions.json が無いビルドでは、既定リージョンに限り instances.json の価格の有無から決める。
export function getAvailability(row, region = getPriceRegion()) {
  if (regionsFile) return regionsFile.availability?.[row.size]?.[region] ?? null;
  if (region !== DEFAULT_PRICE_REGION) return null;
  if (row.price != null) return row.priceCb != null ? "both" : "od";
  return row.priceCb != null ? "cb" : null;
}

// 表示に使う 1 行分の価格。regions.json にそのサイズ自体が載っていないとき
// (regions.json が無い、または追加直後のサイズ) だけ、既定リージョンで
// instances.json の値に落とす。サイズが載っていれば regions.json を正とし、
// 選んだリージョンに値が無ければ null にする。instances.json の priceCb は
// 東京優先で選んだ値なので、既定リージョンで提供の無い行を埋めてはいけない (PRC-001 AC-003)。
export function getPrice(row, region = getPriceRegion()) {
  const { od: regionOd, cb: regionCb } = getRegionPrices(row.size, region);
  const useRow = region === DEFAULT_PRICE_REGION && regionsFile?.prices?.[row.size] == null;
  const od = regionOd ?? (useRow ? (row.price ?? null) : null);
  const cb = regionCb ?? (useRow ? (row.priceCb ?? null) : null);

  // $/GPU は od (regions.json は小数 4 桁) を GPU 数で割ってから 2 桁に丸める。
  // instances.json に落ちたときは、丸める前の価格から計算済みの priceGpu を使う
  // (price は 2 桁に丸めてあり、割り直すと 1 セントずれることがある)。
  const count = parseCount(row.count);
  let gpu = null;
  if (regionOd == null && od != null && row.priceGpu != null) gpu = row.priceGpu;
  else if (od != null && count > 0) gpu = roundUsd(od / count);

  return { od, gpu, cb };
}

// "US East (N. Virginia)" -> "N. Virginia"。括弧が無い名前はそのまま返す。
function shortName(name) {
  return /\(([^)]+)\)\s*$/.exec(name ?? "")?.[1] ?? name ?? "";
}

// 画面に出すリージョンの呼び名: "us-east-1 (N. Virginia)"。regions.json に無ければコードだけ。
// コードだけでは場所が分からない人向けに、AWS の表示名の都市部分を添える (PRC-001 AC-001)。
export function regionLabel(code = getPriceRegion()) {
  const region = (regionsFile?.regions ?? []).find((entry) => entry.code === code);
  const name = shortName(region?.name);
  return name ? `${code} (${name})` : code;
}

// 選択肢を地理グループ (北米 / 南米 / 欧州 / 中東・アフリカ / アジア太平洋) の optgroup にまとめる。
// regions.json の regions は地理グループ順に並んでいるので、順番はそのまま使う。
function buildOptions(select) {
  const fragment = document.createDocumentFragment();
  let group = null;
  let box = null;
  for (const region of regionsFile.regions) {
    const next = regionGroup(region.code);
    if (next !== group) {
      group = next;
      box = document.createElement("optgroup");
      box.label = t(`regionGroups.${group}`);
      fragment.appendChild(box);
    }
    const option = document.createElement("option");
    option.value = region.code;
    option.textContent = regionLabel(region.code);
    box.appendChild(option);
  }
  select.replaceChildren(fragment);
  select.value = getPriceRegion();
}

// ヘッダのリージョン選択。regions.json が無ければ出さない (REG-001 と同じ方針)。
export function initPriceRegionSelect() {
  const select = document.getElementById("price-region");
  if (!select) return;
  if (!regionsFile) {
    select.hidden = true;
    return;
  }

  buildOptions(select);
  select.hidden = false;

  select.addEventListener("change", () => {
    setPriceRegion(select.value);
  });
  // optgroup の見出しは言語ごとに違う
  document.addEventListener("lang-changed", () => buildOptions(select));
}
