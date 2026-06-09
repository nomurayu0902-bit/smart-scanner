# 📱 SmartScanner PWA

書類・名刺スキャナー。カメラで撮影してGoogle Drive / Dropbox / OneDrive / iCloudに保存。
**GitHub → Vercel で1クリックデプロイ対応。**

---

## 🚀 デプロイ手順（GitHub → Vercel）

### 1. GitHubにアップロード

1. [https://github.com](https://github.com) でアカウント登録（無料）
2. 「New repository」→ リポジトリ名 `smart-scanner` → 「Create」
3. このフォルダの中身を全部アップロード：
   - 「uploading an existing file」をクリック
   - フォルダごとドラッグ＆ドロップ

### 2. Vercelでデプロイ

1. [https://vercel.com](https://vercel.com) でGitHubアカウントでログイン
2. 「New Project」→ `smart-scanner` リポジトリを選択
3. 設定はそのまま → 「Deploy」ボタンをクリック
4. 2〜3分でデプロイ完了！URLが発行されます

### 3. スマホにインストール（PWA）

1. 発行されたURL（例：`smart-scanner.vercel.app`）をスマホのChromeで開く
2. ブラウザメニュー（⋮）→「ホーム画面に追加」
3. アプリとして起動できます！

---

## ✨ 機能

- 📄 書類スキャン（複数ページ → PDF/JPEG）
- 🪪 名刺スキャン（Claude AIで全情報自動抽出）
- ☁️ Google Drive / Dropbox / OneDrive / iCloud 連携
- 📱 PWA（ホーム画面に追加してアプリとして使える）
- 📷 カメラ撮影 + ライブラリから読み込み
- 📚 スキャン履歴管理

---

## ⚙️ 名刺OCR設定

名刺のAI自動抽出にはAnthropicのAPIキーが必要です。

1. [https://console.anthropic.com](https://console.anthropic.com) でAPIキーを取得
2. アプリの「設定」タブ → Claude API欄に入力

---

## 📁 ファイル構成

```
scanner-pwa/
├── app/
│   ├── layout.tsx    # PWAメタタグ・レイアウト
│   └── page.tsx      # メインアプリ（全機能）
├── public/
│   └── manifest.json # PWA設定
├── next.config.js    # Next.js設定
├── package.json
└── tsconfig.json
```
