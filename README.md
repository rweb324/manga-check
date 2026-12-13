# 漫画読書チェック（GitHub Pages公開用）

人気漫画1000作品を、表紙を見ながら5択でチェックできるサイトです。
回答は開いたブラウザに自動保存され、同じURLを同じブラウザで開き直すと続きから再開できます。

公開予定URL: https://rweb324.github.io/manga-check/

## このZIPの中身

- `index.html` … サイト本体
- `assets/` … 表紙画像（s0.webp〜s43.webp、44枚）
- `README.md` … この手順書
- `.nojekyll` … GitHub Pages用の設定ファイル

## 公開手順

### 1. リポジトリを作る

1. GitHubにログインします（ユーザー名: `rweb324`）。
2. 右上の「＋」→「New repository」を押します。
3. Repository name に `manga-check` と入力します。
4. 「Public」を選びます（GitHub Pagesで無料公開するために必要です）。
5. 「Create repository」を押します。

### 2. ファイルをアップロードする

1. このZIPを解凍します。
2. 作ったリポジトリのページで「Add file」→「Upload files」を押します。
3. 解凍した中身（`index.html`、`assets` フォルダ、`README.md`、`.nojekyll`）をまとめてドラッグ＆ドロップします。
   - ZIPファイルそのものではなく、解凍した中身を入れてください。
   - `assets` フォルダごと入れると、表紙画像44枚も一緒にアップロードされます。
4. 下の「Commit changes」を押します。

### 3. GitHub Pagesを有効にする

1. リポジトリ上部の「Settings」を開きます。
2. 左メニューの「Pages」を押します。
3. 「Build and deployment」の Source で「Deploy from a branch」を選びます。
4. Branch で `main` と `/ (root)` を選んで「Save」を押します。
5. 数分待ってから https://rweb324.github.io/manga-check/ を開きます。

表紙画像が表示され、10問のチェックが始まれば公開完了です。

## 注意

- 回答の保存はブラウザごとです。Safariで答えた分はSafariに、別のブラウザや端末には引き継がれません。
- DMMアフィリエイトのサイト追加申請は、この新しいURL（https://rweb324.github.io/manga-check/）で出してください。
- 内容を更新するときは、リポジトリで同じ名前のファイルをアップロードし直して「Commit changes」を押すと、数分で反映されます。
