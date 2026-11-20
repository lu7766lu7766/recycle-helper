# AI 回收小幫手

載入自己用 [Teachable Machine](https://teachablemachine.withgoogle.com/) 訓練的圖片模型，上傳照片或開鏡頭，辨識這是哪一類回收物。純前端（HTML、CSS、vanilla JS），不需要後端，辨識在瀏覽器裡用 TensorFlow.js 執行，照片不會上傳。

## 功能

- 輸入或更換模型網址，網址會記在瀏覽器（localStorage），下次打開自動載入
- 最近用過的 5 個模型可以一鍵切換
- 「複製分享連結」會產生 `?model=` 網址，同學打開就直接載入同一個模型
- 上傳照片：點選、拖曳或貼上（手機可以直接拍照）
- 開鏡頭：即時辨識，手機可以切換前後鏡頭
- 類別名稱含「紙、塑膠、金屬、玻璃、一般垃圾」時，會顯示對應的回收提示
- 最高機率低於 60% 時顯示「AI 不太確定」

## 模型網址可以怎麼填

| 寫法 | 範例 |
|---|---|
| Teachable Machine 分享連結 | `https://teachablemachine.withgoogle.com/models/AbC123xYz/` |
| 只貼模型代碼 | `AbC123xYz` |
| 放在網站裡的資料夾 | `./model/`（資料夾裡要有 `model.json`、`metadata.json`、`weights.bin`） |

結尾的 `model.json`、少了最後的 `/` 都會自動修正。

## 放到 GitHub Pages

1. 在 GitHub 建一個新的 repository，把這個資料夾裡的檔案推上去（`index.html` 要在根目錄）。
2. 到 repository 的 **Settings → Pages**，Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾選 `/ (root)`，按 Save。
3. 等一兩分鐘，網址會是 `https://<你的帳號>.github.io/<repository 名稱>/`。

鏡頭只能在 https 或 `localhost` 下使用，GitHub Pages 本身就是 https。

### 想把模型跟網站放在一起（不靠 Google 代管）

在 Teachable Machine 匯出時選 **Download**，把 zip 裡的三個檔案放進 repository 的 `model/` 資料夾，模型網址填 `./model/` 即可。

## 本機測試

鏡頭需要 https 或 localhost，直接雙擊打開 `index.html` 不能用鏡頭。在資料夾裡執行：

```bash
python3 -m http.server 8000
# 或 npx serve .
```

再打開 `http://localhost:8000`。

## 版本說明

`@teachablemachine/image@0.8.5` 只相容 `@tensorflow/tfjs@1.3.1`，`index.html` 已經固定這兩個版本，請不要改成 `@latest`。

## 檔案

```
index.html   頁面結構
style.css    樣式（支援深色模式、手機版）
app.js       模型載入、網址記憶、照片與鏡頭辨識
```
