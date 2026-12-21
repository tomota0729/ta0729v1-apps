"""AeroEdge (7409) 有価証券報告書 第11期(2026年6月期) をSQLite/CSVにまとめるスクリプト.

出典: EDINET 書類管理番号 S100Z4JK (2026年9月28日提出)
https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/S100Z4JK.pdf
数値は有報本文から手で転記したもの。金額の単位は特記なき限り千円。
"""
import csv
import os
import sqlite3

HERE = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(HERE, "aeroedge_yuho.sqlite")
CSV_DIR = os.path.join(HERE, "csv")
DOC_ID = "S100Z4JK"

SCHEMA = """
CREATE TABLE documents (doc_id TEXT PRIMARY KEY, company TEXT, edinet_code TEXT, sec_code TEXT,
  doc_type TEXT, fiscal_period TEXT, period_start TEXT, period_end TEXT, submitted TEXT, source_url TEXT);
CREATE TABLE financials (doc_id TEXT, scope TEXT, fiscal_year TEXT, statement TEXT, item TEXT,
  value REAL, unit TEXT, note TEXT);
CREATE TABLE kpis (doc_id TEXT, fiscal_year TEXT, item TEXT, value REAL, unit TEXT, note TEXT);
CREATE TABLE customers (doc_id TEXT, fiscal_year TEXT, customer TEXT, sales REAL, unit TEXT,
  share_pct REAL, note TEXT);
CREATE TABLE sales_by_region (doc_id TEXT, fiscal_year TEXT, region TEXT, sales REAL, unit TEXT);
CREATE TABLE contracts (doc_id TEXT, counterparty TEXT, category TEXT, signed TEXT, term_start TEXT,
  term_end TEXT, summary TEXT);
CREATE TABLE market_share_schedule (doc_id TEXT, period_from TEXT, machining_share TEXT,
  new_material_share TEXT, note TEXT);
CREATE TABLE major_shareholders (doc_id TEXT, as_of TEXT, rank INTEGER, name TEXT, shares INTEGER,
  pct REAL, note TEXT);
CREATE TABLE risks (doc_id TEXT, category TEXT, no INTEGER, title TEXT, likelihood TEXT,
  timing TEXT, impact TEXT, summary TEXT);
CREATE TABLE capex_plans (doc_id TEXT, site TEXT, content TEXT, total_budget REAL,
  paid_to_date REAL, unit TEXT, funding TEXT, start TEXT, finish TEXT);
CREATE TABLE aircraft_backlog (doc_id TEXT, as_of TEXT, maker TEXT, model TEXT, backlog_units INTEGER,
  deliveries_2024 INTEGER, deliveries_2025 INTEGER, deliveries_2026h1 INTEGER, leap_powered TEXT);
CREATE TABLE facts (doc_id TEXT, topic TEXT, fact TEXT, section TEXT);
"""

DOC = (DOC_ID, "AeroEdge株式会社", "E38695", "7409", "有価証券報告書", "第11期",
       "2025-07-01", "2026-06-30", "2026-09-28",
       "https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/S100Z4JK.pdf")

# ---- 単体 5期推移 (主要な経営指標等の推移) ----
years = ["2022-06", "2023-06", "2024-06", "2025-06", "2026-06"]
standalone = {
    "売上高": [1964694, 2920991, 3350387, 3602276, 5084657],
    "経常利益": [10764, 598189, 842981, 565172, 1173105],
    "当期純利益": [7321, 673039, 698736, 734432, 836215],
    "資本金": [100000, 100000, 482443, 495579, 568136],
    "純資産額": [955006, 1622077, 3094081, 3890227, 4849194],
    "総資産額": [5358096, 5788236, 7236980, 8211404, 11488262],
    "営業CF": [38837, 1077424, 1391430, 1333251, None],
    "投資CF": [-794897, -137360, -1526507, -1952567, None],
    "財務CF": [53371, -337382, 234235, 378651, None],
    "現金及び現金同等物期末残高": [1119296, 1728427, 1813651, 1573893, None],
}
standalone_other = {  # (unit, values)
    "1株当たり純資産額": ("円", [47.52, 80.87, 134.56, 168.51, 195.60]),
    "1株当たり当期純利益": ("円", [0.37, 33.64, 30.56, 31.90, 35.08]),
    "自己資本比率": ("%", [17.7, 27.9, 42.7, 47.3, 42.2]),
    "自己資本利益率": ("%", [0.8, 52.4, 29.7, 21.1, 19.2]),
    "株価収益率": ("倍", [None, None, 16.0, 15.8, 51.4]),
    "従業員数": ("名", [84, 85, 102, 132, 155]),
    "株主総利回り": ("%", [None, None, None, 103.0, 368.1]),
}

# ---- 連結 2026年6月期 ----
cons = [
    ("PL", "売上高", 5084657), ("PL", "売上原価", 2776262), ("PL", "売上総利益", 2308394),
    ("PL", "販売費及び一般管理費", 1163012), ("PL", "営業利益", 1145382),
    ("PL", "営業外収益", 68514), ("PL", "補助金収入(営業外)", 39520), ("PL", "為替差益", 22278),
    ("PL", "営業外費用", 95991), ("PL", "支払利息", 74926), ("PL", "経常利益", 1117905),
    ("PL", "災害による損失", 13895), ("PL", "税金等調整前当期純利益", 1104389),
    ("PL", "法人税等合計", 323374), ("PL", "親会社株主に帰属する当期純利益", 781015),
    ("PL", "研究開発費(販管費内)", 180839), ("PL", "オノプラント取得関連費用", 55200),
    ("PL", "減価償却費", 417302), ("PL", "EBITDA(営業利益+減価償却費)", 1562684),
    ("BS", "現金及び預金", 2628381), ("BS", "売掛金", 983040), ("BS", "製品", 40544),
    ("BS", "仕掛品", 282566), ("BS", "原材料及び貯蔵品", 340257), ("BS", "未収消費税等", 684398),
    ("BS", "流動資産合計", 5118684), ("BS", "建物及び構築物", 2235730),
    ("BS", "機械装置及び運搬具", 2480755), ("BS", "土地", 478253), ("BS", "建設仮勘定", 461608),
    ("BS", "有形固定資産合計", 5952526), ("BS", "のれん", 886719),
    ("BS", "固定資産合計", 7142684), ("BS", "資産合計", 12261369),
    ("BS", "買掛金", 229455), ("BS", "1年内返済予定の長期借入金", 388400),
    ("BS", "未払金", 1254924), ("BS", "流動負債合計", 2204928), ("BS", "長期借入金", 5022509),
    ("BS", "固定負債合計", 5262446), ("BS", "負債合計", 7467374),
    ("BS", "借入金合計", 5410909), ("BS", "利益剰余金", 2887223),
    ("BS", "純資産合計", 4793994), ("BS", "圧縮記帳累計額(補助金)", 2875035),
    ("CF", "営業CF", 2959494), ("CF", "うち補助金の受取額", 1979100),
    ("CF", "投資CF", -3217207), ("CF", "うち有形固定資産の取得", -2481676),
    ("CF", "うち子会社株式取得(オノプラント)", -709294), ("CF", "財務CF", 1309225),
    ("CF", "うち長期借入れ", 1900000), ("CF", "現金及び現金同等物期末残高", 2628381),
    ("CF", "設備投資総額(建設仮勘定含む)", 3103860),
]
cons_ratio = [
    ("指標", "売上総利益率", 45.4, "%"), ("指標", "営業利益率", 22.5, "%"),
    ("指標", "経常利益率", 22.0, "%"), ("指標", "自己資本比率", 39.1, "%"),
    ("指標", "ROE(期末自己資本ベース)", 16.3, "%"), ("指標", "PER(期末株価)", 55.0, "倍"),
    ("指標", "1株当たり純資産(分割後)", 193.37, "円"), ("指標", "EPS(分割後)", 32.77, "円"),
    ("指標", "潜在株式調整後EPS", 29.63, "円"), ("指標", "従業員数(連結)", 208, "名"),
    ("指標", "受注高", 5098994, "千円"), ("指標", "受注残高", 744390, "千円"),
    ("指標", "平均年間給与(単体)", 6374, "千円"), ("指標", "平均年齢(単体)", 36.8, "歳"),
    ("指標", "潜在株式数(新株予約権)", 1769700, "株"), ("指標", "潜在株式の希薄化率", 7.1, "%"),
]

kpis = [
    ("2025-06", "販売ブレード搭載LEAPエンジン基数", 639, "基", "単体"),
    ("2026-06", "販売ブレード搭載LEAPエンジン基数", 847, "基", "前期比+32.6%"),
    ("2025-06", "EBITDA", 1038229, "千円", "単体"),
    ("2026-06", "EBITDA", 1562684, "千円", "連結"),
    ("2025-06", "営業利益", 655174, "千円", "単体"),
    ("2026-06", "営業利益(単体)", 1200582, "千円", "前期比+83.2%"),
]

contracts = [
    ("Safran Aircraft Engines (仏)", "受注契約", "2025-11-20(更新)", "2013-06-01", "2034-12-31",
     "LEAPエンジン向けチタンアルミ製低圧タービンブレードの供給(新材料及び加工)。価格は契約で設定、"
     "為替レンジ超過時・物価指数変動時は価格調整。取引通貨は米ドル。確定発注は数週間分のみ、最低発注数量なし、"
     "自動更新なし。LEAP生産中断時はライン停止要求可(補償なし)。"),
    ("グローバル大手航空機関連メーカー(非開示・海外)", "受注契約", "2024-10-10", "2026-01-01",
     "2036-12-31", "商業用航空機関連部品の供給。最終製品の生産に必要な部品の一定割合を供給。米ドル建て。"),
    ("足利銀行(アレンジャー)/福岡銀行/三菱UFJ銀行", "シンジケートローン", "2024-08-30", "2024-09-17",
     "2034-09-15", "総額33億円(A:20億 10年, B:8億 コミットメント期間付 10年, C:5億 5年)。変動金利、"
     "不動産担保。財務制限条項: 実質自己資本を前期末の70%または13.35億円のいずれか低い額未満にしない。"),
]

share_schedule = [
    ("～2026-06", "40%", "－", ""),
    ("2026-07～", "40%", "徐々に生産拡大し最大40%", "2030年12月までは新材料供給キャパによる上限数量あり"),
    ("2028-01～", "40%台後半", "40%台後半", ""),
]

holders = [  # 2026-06-30, 分割(1:2)前株数
    (1, "菊地歯車株式会社", 2156790, 17.41, "足利市。旧親会社"),
    (2, "豊田通商株式会社", 1380000, 11.14, ""),
    (3, "森西 淳", 1377325, 11.12, "代表取締役社長CEO・創業者"),
    (4, "DMG森精機株式会社", 1200000, 9.68, "2026-04-21 主要株主でなくなる"),
    (5, "株式会社日本政策投資銀行", 838500, 6.77, "2025-12-12 立会外分売で主要株主でなくなる"),
    (6, "野村信託銀行(投信口)", 550000, 4.44, ""),
    (7, "日本カストディ銀行(信託口)", 443900, 3.58, ""),
    (8, "BOFAS INC SEGREGATION ACCOUNT", 203617, 1.64, ""),
    (9, "GOLDMAN SACHS INTERNATIONAL", 198487, 1.60, ""),
    (10, "モルガン・スタンレーMUFG証券", 190431, 1.54, ""),
]

R = "事業に関するリスク"
risks = [
    (R, 1, "特定取引先(仏SAFRAN)及び製品への依存", "中", "長期", "大",
     "SAFRAN向け/同製品の売上比率97.1%。確定発注は数週間分、最低発注数量なし、契約は自動更新でない。"
     "支配株主が競合になる/事業主体変更/オフセット取引/優位な競合出現でシェア減・契約終了の可能性。"
     "機体の重大事故・運航停止でも影響大。"),
    (R, 2, "経済動向の悪化", "中", "特定時期なし", "中", "景気悪化・紛争・感染症・原油高で航空需要減。"),
    (R, 3, "原材料の代替(材料供給元が欧州1社)", "高", "短期", "大",
     "材料はSAFRANから無償支給だが供給元が限定。過去に供給遅延で生産数量に影響。自社新材料で回避を目指す。"),
    (R, 4, "新材料(鋳造)の量産", "中", "中期", "大",
     "2027年6月期から自社新材料を順次供給、最終的に全量切替予定。鋳造量産は初経験で、失敗・遅延・歩留まり未達のリスク。"),
    (R, 5, "新規案件の量産", "中", "短期", "中", "LEAP以外の部品量産で失敗・遅延・歩留まり未達のリスク。"),
    (R, 6, "為替レートの変動", "中", "特定時期なし", "大",
     "米ドル建て輸出。一定レンジ超で価格調整する契約だがレンジ内は為替影響を受ける。円高はマイナス。"),
    (R, 7, "自然災害等", "低", "特定時期なし", "大", "生産拠点は栃木県のみ。"),
    (R, 8, "製品品質・安全", "低", "特定時期なし", "中", "賠償責任は航空PL保険金額が上限。"),
    (R, 9, "生産キャパシティ不足", "中", "短期", "中", "需要・シェア拡大に設備が追いつかないと遅延ペナルティ・信頼低下。"),
    (R, 10, "法的規制", "中", "特定時期なし", "大", "機体の型式証明取消し等で受注減。"),
    (R, 11, "固定資産の減損", "低", "特定時期なし", "中", "2022年6月期まで営業赤字。多額の固定資産。"),
    (R, 12, "のれんの減損", "低", "特定時期なし", "中", "オノプラント買収ののれん8.87億円(14年償却)。"),
    (R, 13, "感染症", "低", "特定時期なし", "中", ""),
    (R, 14, "有利子負債への依存", "低", "中期", "小", "借入金54.1億円(総資産の44.1%)。"),
    (R, 15, "金利の上昇", "低", "中期", "小", ""),
    (R, 16, "財務制限条項", "低", "中期", "小", ""),
    (R, 17, "情報セキュリティ", "低", "特定時期なし", "小", ""),
    ("事業体制に関するリスク", 1, "代表取締役社長(森西淳)への依存", "低", "短期", "小", "創業者・CEO。"),
    ("事業体制に関するリスク", 2, "人財の確保・維持", "低", "短期", "小", ""),
    ("その他のリスク", 1, "ストック・オプションによる希薄化", "低", "中期", "小", "潜在株式1,769,700株(7.1%)。"),
    ("その他のリスク", 2, "配当政策", "低", "中期", "小", "配当実績なし。当面無配の予定。"),
]

capex = [
    ("本社第2工場(足利市)", "生産設備及び検査装置等", 2575000, 886346, "千円", "自己資金及び借入金", "2025-08", "2027-04"),
    ("本社工場A棟/B棟(足利市)", "生産設備及び検査装置等", 2446000, 1130813, "千円", "自己資金及び借入金", "2025-08", "2027-06"),
]

backlog = [
    ("Airbus", "A320neoファミリー", 7469, 602, 607, 271, "LEAP(他1種と選択)"),
    ("Boeing", "737MAX", 5404, 260, 440, 240, "LEAP(100%)"),
    ("COMAC", "C919", 931, 13, 15, 8, "LEAP"),
    ("Airbus", "A350", 870, None, None, None, "非搭載"),
    ("Airbus", "A220", 582, None, None, None, "非搭載"),
    ("Airbus", "A330", 303, None, None, None, "非搭載"),
    ("Boeing", "787", 1195, None, None, None, "非搭載"),
    ("Boeing", "777", 748, None, None, None, "非搭載"),
    ("Boeing", "767", 84, None, None, None, "非搭載"),
]

facts = [
    ("会社概要", "2015年、足利市の菊地歯車から分社化して設立。2023年7月東証グロース上場。本社:足利市寺岡町482-6。", "沿革"),
    ("会社概要", "単一セグメント(加工事業)。2026年6月に株式会社オノプラント(上三川町、機体部品・防衛関連)を9.8億円で完全子会社化。", "事業の内容"),
    ("競争環境", "LEAP向けチタンアルミブレードの供給企業は当社を含めグローバルで2社のみ(もう1社の社名は記載なし)。", "事業の内容"),
    ("製品", "チタンアルミ(Ti-48Al-2Cr-2Nb)はニッケル合金の約半分の比重で耐熱性が高いが、硬く脆く加工が難しい。低圧タービンの最後段を構成。", "事業の内容"),
    ("収益構造", "材料は顧客から無償支給のため変動費が低く、数量増で利益率が上がる構造。", "事業の内容"),
    ("収益構造", "主要顧客の売上: Safran Aircraft Engines 4,934,431千円(97.0%)。地域別ではフランス4,934,431千円、日本131,931千円。", "関連情報"),
    ("業績要因", "2026年6月期の増収要因: エンジン基数847基(+32.6%)、新材料の受託開発売上、円安。", "MD&A"),
    ("キャッシュフロー", "営業CF29.6億円のうち補助金受取が19.8億円。補助金は圧縮記帳(累計28.8億円)。補助金を除くと本業の営業CFは約10億円規模。", "CF計算書/注記"),
    ("資金", "コミットメント付タームローン未実行19億円、当座貸越未実行9億円。", "MD&A"),
    ("株式", "2026-01-01 1:3分割、2026-07-01 1:2分割。分割後発行済株式24,780,972株。", "後発事象"),
    ("株価", "第11期の株主総利回り368.1%(東証グロース250指数106.9%)。", "主要な経営指標"),
    ("戦略", "新材料(自社鋳造)で材料から加工までの垂直統合。2028年1月からシェア40%台後半へ。LEAP以外の航空エンジン部品2件を新工場で量産立上げ(1件は量産開始)。AM(3Dプリンタ)、MROも開発中。", "経営方針"),
    ("市場", "A320neo/737MAXの受注残は年間引渡数の10年分超。2025年引渡: A320neo 607機、737MAX 440機。", "経営環境"),
]


def main():
    if os.path.exists(DB):
        os.remove(DB)
    con = sqlite3.connect(DB)
    con.executescript(SCHEMA)
    con.execute("INSERT INTO documents VALUES (?,?,?,?,?,?,?,?,?,?)", DOC)
    for item, vals in standalone.items():
        for y, v in zip(years, vals):
            if v is not None:
                con.execute("INSERT INTO financials VALUES (?,?,?,?,?,?,?,?)",
                            (DOC_ID, "単体", y, "主要指標", item, v, "千円", ""))
    for item, (unit, vals) in standalone_other.items():
        for y, v in zip(years, vals):
            if v is not None:
                con.execute("INSERT INTO financials VALUES (?,?,?,?,?,?,?,?)",
                            (DOC_ID, "単体", y, "主要指標", item, v, unit,
                             "1株指標は分割遡及調整後(2026/7の1:2分割は除く)" if unit == "円" else ""))
    for st, item, v in cons:
        con.execute("INSERT INTO financials VALUES (?,?,?,?,?,?,?,?)",
                    (DOC_ID, "連結", "2026-06", st, item, v, "千円", "連結初年度"))
    for st, item, v, unit in cons_ratio:
        con.execute("INSERT INTO financials VALUES (?,?,?,?,?,?,?,?)",
                    (DOC_ID, "連結", "2026-06", st, item, v, unit, ""))
    con.executemany("INSERT INTO kpis VALUES (?,?,?,?,?,?)", [(DOC_ID, *k) for k in kpis])
    con.execute("INSERT INTO customers VALUES (?,?,?,?,?,?,?)",
                (DOC_ID, "2026-06", "Safran Aircraft Engines", 4934431, "千円", 97.0,
                 "リスク項目では同社・同製品(関連売上含む)依存度97.1%"))
    con.executemany("INSERT INTO sales_by_region VALUES (?,?,?,?,?)",
                    [(DOC_ID, "2026-06", r, v, "千円") for r, v in
                     [("日本", 131931), ("フランス", 4934431), ("その他", 18294)]])
    con.executemany("INSERT INTO contracts VALUES (?,?,?,?,?,?,?)", [(DOC_ID, *c) for c in contracts])
    con.executemany("INSERT INTO market_share_schedule VALUES (?,?,?,?,?)", [(DOC_ID, *s) for s in share_schedule])
    con.executemany("INSERT INTO major_shareholders VALUES (?,?,?,?,?,?,?)",
                    [(DOC_ID, "2026-06-30", *h) for h in holders])
    con.executemany("INSERT INTO risks VALUES (?,?,?,?,?,?,?,?)", [(DOC_ID, *r) for r in risks])
    con.executemany("INSERT INTO capex_plans VALUES (?,?,?,?,?,?,?,?,?)", [(DOC_ID, *c) for c in capex])
    con.executemany("INSERT INTO aircraft_backlog VALUES (?,?,?,?,?,?,?,?,?)",
                    [(DOC_ID, "2026-06-30", *b) for b in backlog])
    con.executemany("INSERT INTO facts VALUES (?,?,?,?)", [(DOC_ID, *f) for f in facts])
    con.commit()

    os.makedirs(CSV_DIR, exist_ok=True)
    for (table,) in con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall():
        cur = con.execute(f"SELECT * FROM {table}")
        cols = [d[0] for d in cur.description]
        # utf-8-sig: Excelでそのまま開いても文字化けしない
        with open(os.path.join(CSV_DIR, f"{table}.csv"), "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(cols)
            w.writerows(cur.fetchall())
    con.close()


if __name__ == "__main__":
    main()
