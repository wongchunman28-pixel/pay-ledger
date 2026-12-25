# 代付簿 Pay ledger

記錄你和朋友之間代付、分攤和還款的手機網頁 App。每種貨幣分開計算，可離線使用，**賬目只存在手機**，不會上傳。

這個公開項目只有程式碼。**切勿把備份檔放進來**；`.gitignore` 已擋下常用的檔名。

## 安裝到手機

1. GitHub：Settings → Pages → Deploy from a branch → 分支 `main`、資料夾 `/docs`。
2. 用 Safari 開啟 Pages 網址，按分享 → 加入主畫面。
3. **從圖示開啟**才開始記賬。Safari 和安裝後的 App 各有自己的資料。
4. 在「設定」備份，並存到「檔案」。刪除 App 會一併刪除賬目。

## 測試

每個 PR 都會在 GitHub 自動測試計算，並用 Chromium 和 WebKit（Safari 的引擎）走一遍整個 App：記賬、還款、備份、還原和離線重開。

電腦上的 WebKit 不等於 iPhone 的 Safari。以下各項測不到，請在手機上確認：

- 加入主畫面後從圖示開啟，瀏海和底部橫條沒有遮住內容。
- 開啟飛行模式，完全關閉 App 再開啟，賬目仍在。
- 按「備份」後出現分享選單，能存到「檔案」，再從「檔案」還原。
- 輸入金額時出現數字鍵盤，鍵盤沒有遮住正在填寫的欄位。
- 連線時能查到真實匯率（測試用的是固定匯率）。
- 複製對賬文字，貼到 WhatsApp 或 LINE。

## 規則

- 金額以最小單位的整數儲存。JPY、TWD、KRW 等不設小數。
- 除不盡的餘數由付款人承擔；付款人沒有參與分攤時，逐一分給其他人。
- 還款狀態由紀錄即時算出，不另外儲存。
- 還款沒有揀選賬目時，由同一貨幣最舊的欠款開始抵銷。
- 只有跨貨幣還款才會用匯率，儲存後就鎖定。

## 程式

純 HTML、CSS 和 JavaScript 模組，放在 `docs/`，不用打包。

| 檔案 | 用途 |
|---|---|
| `js/money.js` | 貨幣、金額輸入和格式、換算 |
| `js/split.js` | 分攤方法 |
| `js/ledger.js` | 誰欠誰、還款、抵銷和狀態 |
| `js/store.js` | IndexedDB、備份和還原 |
| `js/fx.js` | 市場匯率 |
| `js/statement.js` | 對賬文字 |
| `js/app.js`、`js/views/` | 畫面 |
| `sw.js` | 離線使用 |

修改 `docs/` 後要執行 `npm run stamp`，手機才會收到更新。

```bash
npm test                 # 計算
npm run test:browser     # 整個 App，Chromium（需要 Playwright）
npm run test:webkit      # 整個 App，WebKit（先執行 npx playwright install webkit）
node tests/server.cjs    # 在 http://127.0.0.1:8080/pay-ledger/ 試用
```

`money.js` 裡貨幣的小數位數不可更改，否則已儲存的金額會變。

## 來源

匯率：[currency-api](https://github.com/fawazahmed0/exchange-api)，每日更新，只供參考。查詢時只會送出貨幣代碼和日期。
