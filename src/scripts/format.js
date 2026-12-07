// 表示用の純関数。DOM にも他モジュールにも依存しないため、
// ブラウザ側 (src/scripts/) と Node 側 (scripts/) の両方から import できる。

// count は数値または "1/8" のような分数文字列。
export function parseCount(count) {
  if (typeof count === "number") return count;
  const parts = String(count).split("/");
  return parts.length === 2 ? Number(parts[0]) / Number(parts[1]) : Number(count);
}

// リージョンコードの地理グループ。scripts/lib/regions.mjs の regionGroup と同じ対応表
// (あちらは並べ替えにも使うので別に持っている。増やすときは両方直すこと)。
const REGION_GROUP_PREFIXES = [
  ["na", ["us-", "ca-", "mx-"]],
  ["sa", ["sa-"]],
  ["eu", ["eu-"]],
  ["meaf", ["me-", "il-", "af-"]],
  ["ap", ["ap-"]],
];

export function regionGroup(code) {
  for (const [group, prefixes] of REGION_GROUP_PREFIXES) {
    if (prefixes.some((prefix) => code.startsWith(prefix))) return group;
  }
  return "other";
}

// 金額を小数 2 桁に四捨五入する。12.355 のような 3 桁小数を十進で正しく丸めるため、
// いったん 5 桁の整数にしてから落とす (浮動小数点誤差対策)。
export function roundUsd(value) {
  return Math.round(Math.round(value * 100000) / 1000) / 100;
}

// 数値に 3 桁区切りを入れる。区切るのは整数部だけで、小数部はそのまま残す。
export function formatNumber(num) {
  const [integer, fraction] = num.toString().split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

// "YYYY-MM-DD" または "YYYY-MM" を言語ごとの表記にする。
// 日付: ja "2026年11月26日" / en "November 26, 2026" / ko "2026년 11월 26일"。
// 月のみ: ja "2026年9月" / en "September 2026" / ko "2026년 9월"。
// 形式が違う値はそのまま返す (データ由来の文字列をそのまま出したい)。
export function formatDate(iso, lang = "en") {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(typeof iso === "string" ? iso : "");
  if (!match) return iso == null ? "" : String(iso);
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3] ?? 1)));
  const options = { year: "numeric", month: "long", timeZone: "UTC" };
  if (match[3]) options.day = "numeric";
  return new Intl.DateTimeFormat(lang, options).format(date);
}
