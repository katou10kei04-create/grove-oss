# GitHub 連携

## 設定なしで試す

「GitHub連携を開く」→「GitHub連携をモックで試す」で、模擬リポジトリを選べます。「モックの動作」から認証拒否や期限切れも試せます。以下は GitHub.com の実データを読む場合の手順です。

## 自分で管理する GitHub App を使う

1. 対象の利用許可を確認し、GitHub App で [Device Flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) を有効にします。Webhook は使いません。
2. Repository permissions で Metadata、Contents、Pull requests、Actions を読み取り専用にします。書き込みや管理権限は付けません。インストール時は Only select repositories で必要な対象だけを選びます。
3. 開発サーバーを停止し、ルートの `.env.example` を `.env.local` にコピーして編集します。既存設定がある場合は上書きせず内容を確認してください。下の値はすべて説明用です。

```dotenv
GROVE_GITHUB_LIVE_ENABLED=false
GROVE_GITHUB_CLIENT_ID=example-client-id
GROVE_GITHUB_APP_SLUG=example-reader
GROVE_GITHUB_APP_ID=900000001
GROVE_GITHUB_ALLOWED_REPOSITORY=example-owner/example-project
```

Client ID、App の URL 末尾の名前、数値の App ID、対象の `所有者/リポジトリ` を自分の設定に置き換えます。App ID と対象は両方を設定してください。空欄では対応する制限が働きません。準備後に限り `GROVE_GITHUB_LIVE_ENABLED=true` に変更し、`npm run dev` で再起動します。環境変数に同名の設定があればそちらも確認します。

## 接続と終了

- 「GitHubに接続する」で開始し、本人が開始した操作であること、GitHub の確認画面で App と権限が正しいことを確認して認証します。デバイスコードを他人と共有しないでください。
- インストール先とリポジトリを選びます。対象が出ない場合は App ID、所有者、対象選択と読み取り権限を確認してください。PR やジョブログの取得には API の利用枠を消費します。
- トークンはローカルサーバーのメモリで扱います。設定に個人トークン、Client Secret や秘密鍵を書かないでください。ローカル設定ファイルや取得したログを共有しないでください。
- 「GitHub接続を切断」でローカルの認証情報とキャッシュを破棄します。GitHub 側の認可を取り消す場合は GitHub の設定でも操作します。使わないときは実接続を無効に戻し、サーバーを停止してください。
