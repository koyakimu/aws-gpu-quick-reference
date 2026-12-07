// 比較表 (Compare タブ)。列定義・フィルタ・行数表示・状態の保存を持ち、
// 描画そのものは table-engine.js に任せる。
import { createTable, EMPTY, availabilityCell } from "./table-engine.js";
import { GPU_DATA, EC2_LINKS, GPU_DATASHEET_LINKS } from "./gpu-data.js";
import { parseCount, formatNumber, roundUsd } from "./format.js";
import { t } from "./i18n.js";
import { REGIONS_FILE } from "./regions-data.js";
import { getPrice, getAvailability, getPriceRegion, regionLabel, PRICE_REGION_EVENT } from "./price-region.js";
import { GPU_SPECS } from "./gpu-specs-data.js";
import {
  buildFamilyCheckboxes,
  buildGenerationButtons,
  bindFamilyToggle,
  bindGenerationToggle,
  syncFamilyCheckboxes,
  syncGenerationButtons,
  toggleInArray,
} from "./filter-bar.js";

export const STORAGE_KEY = "gpu-ref-compare";

// Regions タブが世代・ファミリのフィルタを共有するためのイベント (REG-001)。
export const COMPARE_STATE_EVENT = "compare-state-changed";

// REF-001 の 6 グループ。表示順もこの順。
export const COLUMN_GROUPS = ["instance", "gpu", "performance", "connect", "system", "price"];

// GPU 名のチップ。世代で色が変わり、データシートがあればリンクにする。
function gpuChip(value, row) {
  const url = GPU_DATASHEET_LINKS[row.gpu];
  const chip = document.createElement(url ? "a" : "span");
  chip.className = `chip chip-${row.gen}`;
  chip.textContent = row.gpu;
  if (url) {
    chip.href = url;
    chip.target = "_blank";
    chip.rel = "noopener";
    chip.title = `${row.gpu} datasheet`;
  }
  return chip;
}

// ファミリ名は EC2 インスタンス種別のページへのリンク。
function familyLink(value) {
  const url = EC2_LINKS[value];
  if (!url) return value || EMPTY;
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener";
  link.className = "ec2-link";
  link.textContent = value;
  return link;
}

// GPU 数は "1/8" のような分数もそのまま見せる。並べ替えだけ数値に直す (sortValue)。
function countCell(value) {
  return value == null || value === "" ? EMPTY : String(value);
}

// VRAM はインスタンス全体の値 (GPU 数 × 1 GPU あたりの VRAM)。
// count が "1/8" のような分数なら、実際に使える量になる。
function totalVram(row) {
  return row.vramPerGpu == null ? null : Math.round(row.vramPerGpu * parseCount(row.count));
}

function vramCell(_value, row) {
  const total = totalVram(row);
  return total == null ? EMPTY : formatNumber(total);
}

// 演算性能は est の行だけ末尾に * を付ける。notes.fpNote の「*付きは予想値」がその説明。
function perfCell(value, row) {
  if (value == null || value === "") return EMPTY;
  return formatNumber(value) + (row.est ? "*" : "");
}

// 価格 3 列はヘッダで選んだリージョンの値を出す (price-region.js)。
// 行が持つ price / priceCb は、regions.json にそのサイズが無いときの既定リージョン用。
function amount(value) {
  return value == null ? EMPTY : roundUsd(value).toFixed(2);
}

// On-Demand が無く CB だけあるインスタンスは「CB専用」と書く。両方無ければ空欄。
function onDemandCell(_value, row) {
  const { od, cb } = getPrice(row);
  if (od == null) return cb == null ? EMPTY : t("table.cbOnly");
  return roundUsd(od).toFixed(2);
}

// 提供列の並べ替え: 両方 > On-Demand のみ > CB のみ。提供なしは末尾。
const AVAILABILITY_RANK = { both: 3, od: 2, cb: 1 };

function priceColumn(key, labelKey, pick) {
  return {
    key,
    group: "price",
    labelKey,
    type: "price",
    format: (_value, row) => amount(pick(getPrice(row))),
    sortValue: (row) => pick(getPrice(row)),
  };
}

// GPU 単体のスペック (gpu-specs.json) から引く列。行ではなく gpuKey に紐づく値なので、
// format と sortValue の両方で同じ引き方をする。est の * は付けない (データシートの実測値)。
function specValue(row, field) {
  const spec = GPU_SPECS[row.gpuKey];
  const value = spec ? spec[field] : null;
  return value == null ? null : value;
}

function specColumn(field, labelKey) {
  return {
    key: `spec-${field}`,
    group: "performance",
    labelKey,
    type: "number",
    format: (_value, row) => {
      const value = specValue(row, field);
      return value == null ? EMPTY : formatNumber(value);
    },
    sortValue: (row) => specValue(row, field),
  };
}

// 演算性能の列。ラベル以外は同じ扱いなので定義をまとめて作る。
const PERF_COLUMNS = [
  ["fp16NonTc", "table.fp16Cuda"],
  ["fp16Dense", "table.fp16Dense"],
  ["fp16Sparse", "table.fp16Sparse"],
  ["fp8Dense", "table.fp8Dense"],
  ["fp8Sparse", "table.fp8Sparse"],
  ["fp4Dense", "table.fp4Dense"],
  ["fp4Sparse", "table.fp4Sparse"],
].map(([key, labelKey]) => ({
  key,
  group: "performance",
  labelKey,
  type: "number",
  format: perfCell,
}));

// GPU 単体のデータシート値 (gpu-specs.json) から引く列。精度の高い順に並ぶよう、
// FP32 / TF32 / BF16 は FP16 CUDA の直後に挟み、INT8 (TOPS) は末尾に置く。
PERF_COLUMNS.splice(
  1,
  0,
  specColumn("fp32", "table.fp32"),
  specColumn("tf32Dense", "table.tf32Dense"),
  specColumn("bf16Dense", "table.bf16Dense"),
  specColumn("bf16Sparse", "table.bf16Sparse"),
);
PERF_COLUMNS.push(specColumn("int8Dense", "table.int8Dense"), specColumn("int8Sparse", "table.int8Sparse"));

export const COMPARE_COLUMNS = [
  // 読み手は NVIDIA 側 (GPU → ファミリ → サイズ) から見るので、GPU を先頭の固定列にする。
  { key: "gpu", group: "gpu", labelKey: "table.gpuModel", type: "text", sticky: true, format: gpuChip },
  { key: "ec2", group: "instance", labelKey: "table.ec2Type", type: "text", format: familyLink },
  { key: "size", group: "instance", labelKey: "table.instanceSize", type: "text", mono: true },
  {
    key: "count",
    group: "gpu",
    labelKey: "table.gpuCount",
    type: "number",
    format: countCell,
    sortValue: (row) => parseCount(row.count),
  },
  {
    key: "vramPerGpu",
    group: "gpu",
    labelKey: "table.vram",
    type: "number",
    format: vramCell,
    sortValue: totalVram,
  },
  ...PERF_COLUMNS,
  { key: "efa", group: "connect", labelKey: "table.efa", type: "text", mono: true },
  { key: "pcie", group: "connect", labelKey: "table.pcie", type: "text", mono: true },
  { key: "vcpu", group: "system", labelKey: "table.vcpu", type: "number" },
  { key: "mem", group: "system", labelKey: "table.memory", type: "text", mono: true, align: "right" },
  { key: "nvme", group: "system", labelKey: "table.nvme", type: "text", mono: true, align: "right" },
  {
    key: "price",
    group: "price",
    labelKey: "table.onDemand",
    type: "price",
    format: onDemandCell,
    sortValue: (row) => getPrice(row).od,
  },
  priceColumn("priceGpu", "table.perGpu", (price) => price.gpu),
  priceColumn("priceCb", "table.cb", (price) => price.cb),
  // 選んだ価格リージョンでの提供状況 (OD / CB)。価格が「—」の理由がその場で分かるようにする。
  {
    key: "availability",
    group: "price",
    labelKey: "table.availability",
    type: "availability",
    format: (_value, row) => availabilityCell(getAvailability(row)),
    sortValue: (row) => AVAILABILITY_RANK[getAvailability(row)] ?? null,
  },
];

export function defaultState() {
  return {
    sortKey: null,
    sortDir: null,
    hiddenGroups: [],
    generations: [],
    families: [],
    onlyInRegion: false,
  };
}

function asStringArray(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

export function loadState() {
  const state = defaultState();
  let stored;
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
  } catch {
    return state; // 壊れた値は黙って既定に戻す。表が出ないより良い。
  }
  if (!stored || typeof stored !== "object") return state;

  state.hiddenGroups = asStringArray(stored.hiddenGroups).filter((g) => COLUMN_GROUPS.includes(g));
  state.generations = asStringArray(stored.generations);
  return state;
}

// REF-001: 保存するのは hiddenGroups と世代フィルタだけ。ソートとリージョンは保存しない。
export function saveState(state) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ hiddenGroups: state.hiddenGroups, generations: state.generations }),
  );
}

// 選んだリージョンで提供のある行だけ残す (REF-001)。
// region が null、または regions.json が無ければ素通し。
export function regionFilter(rows, region, file = REGIONS_FILE) {
  if (!region || !file) return rows;
  return rows.filter((row) => file.availability?.[row.size]?.[region] != null);
}

export function filterRows(rows, state, file = REGIONS_FILE) {
  const gens = new Set(state.generations);
  const families = new Set(state.families);
  const filtered = rows.filter((row) => {
    if (gens.size > 0 && !gens.has(row.gen)) return false;
    if (families.size > 0 && !families.has(row.ec2)) return false;
    return true;
  });
  // 絞り込みの基準はヘッダの価格リージョン。チェックが外れていれば全行。
  return regionFilter(filtered, state.onlyInRegion ? getPriceRegion() : null, file);
}

export function formatRowCount(shown, total) {
  return t("filters.rowCount").replace("{shown}", String(shown)).replace("{total}", String(total));
}

// 呼び出し側が渡す余分なオプション (旧 now など) は無視する。
export function initCompareView({ rows = GPU_DATA, regionsFile = REGIONS_FILE } = {}) {
  const mount = document.getElementById("compare-table");
  if (!mount) return { update() {} };

  const genBox = document.getElementById("gen-filters");
  const familyBox = document.getElementById("family-filters");
  const columnBox = document.getElementById("column-toggles");
  const counter = document.getElementById("compare-row-count");

  const state = loadState();

  const table = createTable({
    columns: COMPARE_COLUMNS,
    rows: filterRows(rows, state, regionsFile),
    state,
    // データ順のときだけ世代の帯を挟み、同じ GPU / ファミリの繰り返しを空欄にする。
    bandBy: (row) => row.gen,
    bandLabel: (gen) => t(`generations.${gen}`),
    collapseRepeats: {
      gpu: (row, prev) => prev.gen === row.gen && prev.gpu === row.gpu,
      ec2: (row, prev) => prev.gen === row.gen && prev.gpu === row.gpu && prev.ec2 === row.ec2,
    },
    onStateChange(next) {
      // ソートだけがここから来る。保存はしない (REF-001)。
      state.sortKey = next.sortKey;
      state.sortDir = next.sortDir;
      update();
    },
    // 価格列の真上に、どのリージョンの価格かを出す (PRC-001 AC-001)。
    groupHeader(group) {
      if (group === "gpu") return "";
      if (group === "price") return `${t("groups.price")} · ${regionLabel()}`;
      return t(`groups.${group}`);
    },
    i18n: t,
  });

  const empty = document.createElement("p");
  empty.className = "empty";
  empty.hidden = true;

  mount.replaceChildren(table.el, empty);

  function notifyStateChanged() {
    document.dispatchEvent(new CustomEvent(COMPARE_STATE_EVENT, { detail: { state, source: "compare" } }));
  }

  function update() {
    const shown = filterRows(rows, state, regionsFile);
    table.update(shown, state);
    empty.textContent = t("placeholders.noRows");
    empty.hidden = shown.length > 0;
    if (counter) counter.textContent = formatRowCount(shown.length, rows.length);
  }

  function buildGenerationFilters() {
    buildGenerationButtons(genBox, rows, state, t);
  }

  function buildFamilyFilters() {
    buildFamilyCheckboxes(familyBox, rows, state);
  }

  function buildColumnToggles() {
    if (!columnBox) return;
    const fragment = document.createDocumentFragment();
    for (const group of COLUMN_GROUPS) {
      const label = document.createElement("label");
      label.className = "menu-item";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.dataset.group = group;
      input.checked = !state.hiddenGroups.includes(group);
      label.appendChild(input);
      label.appendChild(document.createTextNode(t(`groups.${group}`)));
      fragment.appendChild(label);
    }
    columnBox.replaceChildren(fragment);
  }

  // 提供リージョンの絞り込みは regions.json があるときだけ出す (REF-001)。
  // 基準はヘッダの価格リージョンで、保存はしない。
  function initOnlyInRegion() {
    const checkbox = document.getElementById("only-in-region");
    if (!checkbox) return;
    const box = document.getElementById("only-in-region-ctl") || checkbox.closest("label");
    if (box) box.hidden = !regionsFile;
    if (!regionsFile) return;
    checkbox.checked = state.onlyInRegion;
    checkbox.addEventListener("change", () => {
      state.onlyInRegion = checkbox.checked;
      notifyStateChanged();
      update();
    });
  }

  bindGenerationToggle(genBox, state, () => {
    saveState(state);
    notifyStateChanged();
    update();
  });

  // ファミリは保存しない (REF-001)
  bindFamilyToggle(familyBox, state, () => {
    notifyStateChanged();
    update();
  });

  if (columnBox) {
    columnBox.addEventListener("change", (event) => {
      const input = event.target.closest("[data-group]");
      if (!input) return;
      toggleInArray(state.hiddenGroups, input.dataset.group);
      saveState(state);
      notifyStateChanged();
      update();
    });
  }

  buildGenerationFilters();
  buildFamilyFilters();
  buildColumnToggles();
  initOnlyInRegion();
  update();

  // Regions タブのフィルタバーは同じ state を映す 2 つ目の UI なので、
  // 向こうで世代・ファミリが変わったらこちらのボタンも合わせる (REG-001)。
  document.addEventListener(COMPARE_STATE_EVENT, (event) => {
    if (event.detail?.source === "compare") return;
    const next = event.detail?.state;
    if (!next) return;
    state.generations = next.generations;
    state.families = next.families;
    syncGenerationButtons(genBox, state);
    syncFamilyCheckboxes(familyBox, state);
    update();
  });

  // ヘッダで価格のリージョンが変わったら金額を引き直す。
  // 「選択リージョンで提供のみ」がオンなら行の絞り込みもここで追従する。
  document.addEventListener(PRICE_REGION_EVENT, update);

  // 言語切替のたびに見出しとフィルタのラベルを引き直す。
  // ファミリ名は製品名なので訳さない = 作り直す必要がない。
  document.addEventListener("lang-changed", () => {
    buildGenerationFilters();
    buildColumnToggles();
    update();
  });

  return { update };
}
