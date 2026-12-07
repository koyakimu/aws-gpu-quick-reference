// CB (Capacity Blocks) 価格を pricing.json から取得し、
// data/instances.json の priceCb / tokyo / cbAsOf を更新する。
//   node scripts/update-cb-pricing.mjs
//   node scripts/update-cb-pricing.mjs --dry-run
import { readInstances, writeInstances } from "./lib/instances-file.mjs";
import { applyCbPricing, feedCheckedDate, unmatchedFeedKeys } from "./lib/cb-pricing.mjs";

const PRICING_URL =
  "https://raw.githubusercontent.com/koyakimu/ec2-capacity-blocks-for-ml-pricing-json/refs/heads/main/data/pricing.json";

const res = await fetch(PRICING_URL);
if (!res.ok) {
  console.error(`Failed to fetch pricing.json: ${res.status}`);
  process.exit(1);
}
const { metadata, instance_types: instanceTypes } = await res.json();
if (!instanceTypes || Object.keys(instanceTypes).length === 0) {
  console.error("pricing.json has no instance_types; aborting without writing");
  process.exit(1);
}

const file = readInstances();
const { instances, changes } = applyCbPricing(file.instances, instanceTypes);

for (const key of unmatchedFeedKeys(file.instances, instanceTypes)) {
  console.error(`warning: no row for ${key}`);
}

// cbAsOf はフィードが AWS の料金ページを最後に取得した日 (PRC-001)。
// 読めないときは前回の値を残す (実行日で埋めると、確認していない日を確認日として出してしまう)。
const checked = feedCheckedDate(metadata);
if (!checked) console.error("warning: pricing.json has no metadata.last_updated; keeping cbAsOf");
const cbAsOf = checked ?? file.cbAsOf ?? null;
if (file.cbAsOf !== cbAsOf) changes.push(`cbAsOf: ${file.cbAsOf ?? "(none)"} -> ${cbAsOf}`);

if (changes.length === 0) {
  console.log("CB pricing is up to date.");
} else if (process.argv.includes("--dry-run")) {
  console.log("Would update CB pricing:");
  for (const change of changes) console.log(`  ${change}`);
} else {
  writeInstances({ ...file, cbAsOf, instances });
  console.log("Updated CB pricing:");
  for (const change of changes) console.log(`  ${change}`);
}
