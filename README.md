# 會計＋利得稅計算系統（試行版）

## 狀態
Reference Collection → **Build Trial → Test → Fix Error／Alignment**（本包已完成至測試並修正）  
**未做** Commissioning／正式站／公開部署。

## 四段流程
1. **資料入帳／記帳 → 會計系統**：日記帳、試算表、損益表、財務狀況表  
2. **審計 → 審計調整 → 經審計財務報表**（與稅務調整分開）  
3. **稅務調整 → 稅務計算（QP／IR957 式）→ 報稅表欄位摘要**  
4. **回覆信草稿**（不對外寄出）

## 本機開啟
用瀏覽器開啟 `index.html`（或任何靜態伺服器）。資料存 localStorage。

## 測試
```bash
node tests/run-tests.mjs
```
含 HKICPA QP Module 14 Pilot Paper Moon-HK Answer 1(c) 核對。

## 參考
- HKICPA QP M14 Pilot Paper: https://www.hkicpa.org.hk/-/media/HKICPA-Website/New-HKICPA/Become-a-Hong-Kong-CPA/New-QP/Pilot-Paper-M11-M14/M14-Pilot-Paper.pdf
- 稅務局利得稅: https://www.ird.gov.hk/chi/tax/bus_pft.htm
- 稅務局兩級制 FAQ: https://www.ird.gov.hk/chi/faq/2tr.htm
- 稅務局 IR957: https://www.ird.gov.hk/eng/pdf/ir957e.pdf
- 本機稅率核對：`/workspace/hk-tax-tool/site/official-data.js`

## 免責
工作底稿，非正式稅務局表格；須由會計師覆核。
