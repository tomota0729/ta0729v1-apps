# AeroEdge（7409）有価証券報告書 DB

- 出典: 有価証券報告書 第11期（2025/7/1〜2026/6/30）、2026年9月28日提出、EDINET 書類番号 S100Z4JK
  - https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/S100Z4JK.pdf
- `aeroedge_yuho.sqlite` … SQLite データベース
- `csv/` … テーブルごとのCSV（Excel で開いても文字化けしない UTF-8 BOM 付き）
- `build_db.py` … 再作成用スクリプト（`python3 build_db.py`）。数値は有報本文から転記。

## テーブル

| テーブル | 内容 |
|---|---|
| documents | 書類の基本情報 |
| financials | 単体5期推移（2022/6〜2026/6）と連結（2026/6）のPL・BS・CF・指標。単位は unit 列 |
| kpis | エンジン基数（639→847基）、EBITDAなど |
| customers / sales_by_region | 主要顧客（Safran 97.0%）、地域別売上 |
| contracts | Safranとの供給契約、非開示の大手との契約、シンジケートローン |
| market_share_schedule | LEAP向けシェアの予定（40%→2028年から40%台後半） |
| major_shareholders | 大株主上位10名（2026/6/30、分割前株数） |
| risks | 事業等のリスク21項目（可能性・時期・影響度つき） |
| capex_plans | 設備投資計画（総額50億円規模） |
| aircraft_backlog | 機種別の受注残・引渡機数 |
| facts | 有報から拾った要点メモ |

## クエリ例

```sql
-- 単体の売上・経常利益の推移
SELECT fiscal_year, item, value FROM financials
WHERE scope='単体' AND item IN ('売上高','経常利益') ORDER BY item, fiscal_year;

-- 影響度「大」のリスク
SELECT title, likelihood, timing FROM risks WHERE impact='大';
```
