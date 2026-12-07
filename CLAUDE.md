# CLAUDE.md

AWS EC2 GPUインスタンスの比較表を表示する静的Webサイト。

## 構成

- Vite + vite-plugin-singlefile でビルド
- ソースは `src/` 配下にモジュール分割（CSS/JS/HTML/i18n）
- `npm run build` で `dist/index.html` に単一HTMLを出力
- デプロイ: GitHub Actions で `npm run build` → `dist/` を GitHub Pages にデプロイ
- PR では `.github/workflows/ci.yml` が `npm test` と `npm run build` を実行する

### ディレクトリ構成

```
data/                     # データの正（JSON）。下の「データ更新」を参照
docs/apd/                 # design.md / decisions.md / spec-*.md（機能の仕様）
scripts/                  # データ更新の CLI（update-*.mjs）と純関数（lib/）
src/
├── index.html            # HTMLテンプレート
├── styles/
│   ├── tokens.css        # 色・余白・文字・角丸のトークン（ダーク既定 + [data-theme="light"]）
│   ├── base.css          # リセット、共通部品、唯一のブレークポイント（768px）
│   ├── header.css        # ヘッダ、タブ、フィルタバー
│   ├── table.css         # 表エンジンの共通スタイル、固定列、チップ
│   └── calculator.css    # 計算ツール
├── scripts/
│   ├── main.js           # エントリーポイント（初期化・イベント登録）
│   ├── table-engine.js   # 汎用の表エンジン（並べ替え、列グループ、帯）
│   ├── compare-view.js   # Compare タブ（列定義、フィルタ、状態の保存）
│   ├── regions-view.js   # Regions タブ
│   ├── gpu-specs-view.js # GPU タブ上段（GPU スペック）
│   ├── features-view.js  # GPU タブ下段（機能マトリクス）
│   ├── filter-bar.js     # 世代・ファミリのフィルタ部品（Compare / Regions で共有）
│   ├── price-region.js   # ヘッダの価格リージョン選択と価格の引き当て
│   ├── calculator.js     # コスト計算
│   ├── tabs.js / theme.js / i18n.js / format.js
│   └── gpu-data.js / regions-data.js / gpu-specs-data.js / features-data.js  # JSON を読む薄い層
└── i18n/                 # ja.js / en.js / ko.js（キー集合は 3 つとも同じにする）
tests/                    # Vitest（jsdom）
```

コード中のコメントにある `REF-001` / `REG-001` / `GPU-001` / `PRC-001` / `CAL-001` / `I18N-001` / `UI-001` は `docs/apd/spec-*.md` の `spec_id`。

### 開発コマンド

- `npm run dev` — Vite開発サーバー（HMR対応）
- `npm run build` — `dist/index.html` に単一HTMLを出力
- `npm run preview` — ビルド結果のプレビュー
- `npm test` — Vitest で単体テスト実行

## データ更新

### GPUスペック

- `data/aws-ec2-nvidia-gpu-specs.json` は `instances.json` の演算性能（`fp16*` / `fp8*` / `fp4*`）と VRAM を検証する照合用のファイル（`tests/gpu-data.test.js`）。表示には使わない
- `data/gpu-reference-sources.md` は `instances.json` の演算性能の出典と、データシートに無い値（推定値・8 GPU 構成からの算出）の導出記録。値を変えたらここの記述と更新履歴も直す
- 新しい GPU を追加する場合は、まずこの JSON と `data/gpu-specs.json` / `data/gpu-features.json` を更新してから `data/instances.json` にレコードを追加

### instances.json

データの正は `data/instances.json`。`src/scripts/gpu-data.js` は JSON を読むだけの薄い層で、
`GPU_DATA` / `EC2_LINKS` / `GPU_DATASHEET_LINKS` / `PRICING_META` を export する。
1 レコード 1 インスタンスサイズで、各レコードは次のフィールドを持つ:

```javascript
{ gen, gpu, gpuKey, ec2, size, unit, count, vramPerGpu,
  fp16NonTc, fp16Dense, fp16Sparse, fp8Dense, fp8Sparse, fp4Dense, fp4Sparse,
  est, efa, pcie, vcpu, mem, nvme, price, priceGpu, priceCb, tokyo, addedAt }
```

`tokyo` は更新スクリプトが保守しているが、画面には出していない（比較表の「提供」列は `regions.json` の `availability` を選択中の価格リージョンで引く）。

`price` / `priceGpu` / `priceCb` は数値または `null`（= 提供なし）。比較表は小数 2 桁で出し、`null` は「—」になる。

### GPU スペック (data/gpu-specs.json)

GPU タブ上段の「GPU スペック」表と、比較表の FP32 / TF32 / BF16 / INT8 列が読むファイル。gpuKey ごとに 1 エントリで、`fp64` 〜 `int8Sparse` (TFLOPS、INT8 のみ TOPS)、`memoryGb` / `memoryBandwidthGbs` / `tdpW`、`source` (参照した NVIDIA のページ or データシート PDF の URL)、`notes` を持つ。

編集の決まり:

- 値は **NVIDIA 公式データシート / 製品ページの記載だけ**を入れる。記憶や他サイトからの推定は入れない
- データシートに載っていない項目は `null` にする (表では — と表示される)。0 で埋めない
- データシートがスパース値しか載せていない場合は Dense = その半分とし、その旨を `notes` に書く
- `source` は実際にその数値を読んだ URL にする。複数ページを使った場合は主たる URL を `source` に置き、残りを `notes` に書く
- 追加・変更したら `data/instances.json` の `fp16Dense` / `fp8Dense` / `fp4Dense` と突き合わせる。食い違ったら instances.json を黙って直さず、どちらが正しいかを確認する

比較表の FP32 / TF32 Dense / BF16 Dense・Sparse / INT8 Dense・Sparse 列はこのファイルから gpuKey で引く（`compare-view.js` の `specColumn`）。`null` の項目は — になる。比較表の VRAM 列はインスタンス全体の値（`count` × `vramPerGpu`）で、`instances.json` のフィールドは 1 GPU あたりのまま。

`tests/gpu-specs.test.js` が守っている: instances.json の全 gpuKey にエントリがあること、`source` が URL であること、数値フィールドがすべて正数か `null` であること、GPU タブが 18 行描かれること、比較表に FP32 列があること。

### インスタンスがまだ無い GPU (data/gpu-specs.json の extraGpus)

AWS が採用を発表済みでインスタンス型名・価格が未公開の GPU は、`instances.json` には
何も足さず、`data/gpu-specs.json` のトップレベル `extraGpus` に並び順のヒントを書く。

```json
"extraGpus": [
  { "gpuKey": "gb300", "gpu": "GB300", "gen": "blackwell", "after": "gb200", "announced": true }
]
```

- `after` … この gpuKey の直後に行を差し込む (見つからなければ末尾)
- `announced: true` … GPU タブの行に「発表済み」の印 (i18n `gpu.announced`) を付ける
- `data/gpu-features.json` 側にも同じ gpuKey のエントリと `sources` を足す
- 表示名 (`gpu`) は `src/scripts/gpu-data.js` の `GPU_DATASHEET_LINKS` のキーと一致させる
- インスタンスが出たら `instances.json` に足してこの項目を消す
  (同じ gpuKey が instances.json にあれば extraGpus 側は無視される)

### 価格更新

#### On-Demand 価格

**AWS Price List Bulk API**を使用して最新価格を取得可能:
```
https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/index.json
```

- ファイルサイズが大きい（数百MB）ため、ダウンロードと解析に時間がかかる
- `products` セクションでインスタンスタイプを検索
- `terms.OnDemand` セクションで価格情報を取得
- リージョン別の価格は `location` フィールドで識別
- 東京リージョンは `"Asia Pacific (Tokyo)"` または `ap-northeast-1`

**代替手段:**
- AWS CLI: `aws pricing get-products --service-code AmazonEC2 --filters ...`
- AWS SDKを使用したプログラマティックアクセス

On-Demand 価格の更新は `node scripts/update-od-pricing.mjs`（`--dry-run` で書き込みなし）。us-east-1 の価格で `price` / `priceGpu` を、東京の有無で `tokyo` を更新する。

- `pricingAsOf` は「最後に Price List と突き合わせた日」（`YYYY-MM-DD`、UTC）。取得と検証が通れば、価格に変更が無くても実行日に書き換える。表示は `formatDate` が言語ごとの日付表記にする
- サイトに出す日付は 3 つとも「最後に取得元と突き合わせた日」: `pricingAsOf`（On-Demand）、`cbAsOf`（CB）、`regions.json` の `generatedAt`。データに変更が無くても更新が通れば進める。`cbAsOf` だけは実行日ではなく、CB 価格 JSON が AWS の料金ページを取得した日（`metadata.last_updated`）を入れる。ビルド日は出さない。cron は毎時 0 分を避ける（GitHub Actions の `schedule` が大きく遅れるため）
- **自動化済み**: `.github/workflows/update-od-pricing.yml` が毎週月曜 17:47 JST の cron と `workflow_dispatch` で実行し、`data/instances.json` を main にコミットして deploy を起動する。手動実行は `gh workflow run update-od-pricing.yml`

#### CB (Capacity Blocks) 価格更新

CB価格データソース:
https://raw.githubusercontent.com/koyakimu/ec2-capacity-blocks-for-ml-pricing-json/refs/heads/main/data/pricing.json

JSONの `instance_types.<インスタンス名>.pricing` 配列から `accelerator_hourly_rate_usd` を参照し、`data/instances.json` の `priceCb` フィールドを更新する。
- リージョンの優先順位は 東京 (ap-northeast-1) → us-east-1 → us-east-2 → us-west-2 → レートを持つ先頭のエントリ（東京以外を使った場合は変更ログにリージョン名を出す）
- `accelerator_hourly_rate_usd` が数値でないエントリ（`"N/A"` など）はレート無しとして飛ばす
- 価格は数値のまま小数点第2位に四捨五入して保存する
- CB フィードに東京が載っている行は `tokyo` を `true` にする。`tokyo` は「On-Demand か CB のどちらかで東京から使えるか」なので、CB 側からは `false` に倒さない

判定ロジックは `scripts/lib/cb-pricing.mjs` の純関数（`pickRate` / `applyCbPricing` / `feedCheckedDate` / `unmatchedFeedKeys`）にあり、`tests/update-cb-pricing.test.js` でテストする。ファイルの読み書きは `scripts/lib/instances-file.mjs` の `readInstances` / `writeInstances` を使う（1 レコード 1 行の書式を保つため、別のシリアライザを書かないこと）。`scripts/update-cb-pricing.mjs` は fetch と入出力だけの薄い CLI で、フィードにあって `instances.json` に無いサイズを `warning: no row for <key>` として stderr に出す（trn / inf 系は対象外なので除く）。

**この更新は自動化済み**: `.github/workflows/update-cb-pricing.yml` が毎日 18:17 JST と `repository_dispatch`（`cb-pricing-updated`）で `scripts/update-cb-pricing.mjs` を実行し、`cbAsOf`（CB 価格の最終確認日、UTC）をフィードの `metadata.last_updated` の日付にして、差分があれば `data/instances.json` を main にコミットして deploy を起動する。手動実行は `gh workflow run update-cb-pricing.yml` または `node scripts/update-cb-pricing.mjs`（`--dry-run` で書き込みなし）。

#### リージョン別の提供有無と価格 (data/regions.json)

`data/regions.json` は `scripts/update-regions.mjs` が生成する。**手で編集しない。**
`availability`（提供有無）と `prices`（リージョン別価格）の 2 本を持つ。

```jsonc
"prices": {
  "p5.48xlarge": {
    "ap-northeast-1": {"od": 68.8, "cb": 4.72},  // od = インスタンス単位の $/h
    "us-east-1": {"od": 55.04, "cb": 5.19}       // cb = GPU 1 枚あたりの $/h (priceCb と同じ単位)
  }
}
```

- AWS Price List の `region_index.json` から通常リージョン (Local Zone と GovCloud を除く 34 件) を取り、各リージョンの `index.json` をストリームで走査する。`products` で Linux / Shared の提供有無を、`terms.OnDemand` で時間単価を採る。走査器は `scripts/lib/od-pricing.mjs` の `scanPriceListFull` 1 本で、`update-od-pricing.mjs`（us-east-1 のみ）と共有する
- `od` は小数 4 桁まで残す（2 桁に丸めてから GPU 数で割ると $/GPU が 1 セントずれるため。表示側が割ってから 2 桁に丸める）。`cb` は小数 2 桁
- 価格の条件は Linux / Shared / Used / preInstalledSw NA / BYOL 以外、複数該当時は最安。提供有無の判定はそれより緩く Linux / Shared だけを見る
- Capacity Blocks 側は CB 価格 JSON の `instance_types.<size>.pricing[]` から `region_code`（Local Zone は親リージョンに寄せる）と `accelerator_hourly_rate_usd` を取る
- `terms` まで読むため 1 リージョン 300〜480MB を丸ごと落とす（提供有無だけを見ていた頃の 2〜3 倍）。実測は 34 リージョンで転送 10〜15GB・2〜5 分（回線次第。CI の `timeout-minutes` は 90）
- 1 リージョンの取得失敗では止まらない。そのリージョンは前回値を保持して警告のみ（価格は前回の `od` だけ戻し、`cb` は今回の値を使う）。全リージョン失敗のときだけ終了コード 1
- `availability` / `prices` のリージョンキーは並列走査の完了順ではなくリージョンコード順に揃える。実行ごとにキー順が変わると `sameExceptGeneratedAt` が毎回「差分あり」と判定してしまうため
- UI 側はヘッダの `#price-region` で選んだリージョンの価格を `src/scripts/price-region.js` 経由で読む。既定は `us-east-1` で、`prices` にそのサイズ自体が無いときだけ `instances.json` の `price` / `priceCb` に落ちる（サイズが載っていてリージョンの値が無ければ「—」）

**自動化済み**: `.github/workflows/update-regions.yml` が毎週月曜 18:37 JST の cron と `workflow_dispatch` で実行し、全リージョンの取得が通れば `generatedAt` を進めて main にコミットして deploy を起動する。手動実行は `gh workflow run update-regions.yml` または `node scripts/update-regions.mjs`（`--dry-run` で書き込みなし）。

### GPU 機能マトリクス (data/gpu-features.json)

`data/gpu-features.json` は**手書き**。Features タブ（`src/scripts/features-view.js`）が読む。

- `features[]` が列の並びと種類を決める。`gpus.<gpuKey>` が行で、値は `true` / `false` / `"partial"`
- `"partial"` のセルには `notes.<機能キー>` に日本語の注釈を書く。表では「△ n」と番号が付き、表の下の一覧に出る
- 機能名と説明は i18n 辞書の `features.<キー>.label` / `.desc`（ja / en / ko の 3 つとも必要）
- `sources.<gpuKey>` に根拠にした NVIDIA データシートの URL を残す
- GPU を追加したら `instances.json` の `gpuKey` と同じキーで 1 件足す。`tests/gpu-data.test.js` の "gpu-features.json covers every gpuKey" が、全 `gpuKey` の存在・未定義の機能キーが無いこと・`sources` の有無を検証する
