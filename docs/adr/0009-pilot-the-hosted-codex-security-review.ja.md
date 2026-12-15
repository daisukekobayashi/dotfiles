---
status: accepted
---

# delivery が数える前にホスト型 Codex セキュリティレビューを試行する

[English](0009-pilot-the-hosted-codex-security-review.md)

## 背景

[#446](https://github.com/daisukekobayashi/dotfiles/issues/446)
([PR #449](https://github.com/daisukekobayashi/dotfiles/pull/449)) 以降、必須の
`change-security-review` が実施されないと、リカバリーがそれを完了するか、ユーザーが
現在の head を例外とするまで、そのフェーズは Missing Prerequisites に従って止まり
ます。セキュリティカバレッジとして
数えるのは、チェック済みの `completed` レポートだけです。ほかのレビュアーの出力、
ホスト型レビュー、人によるレビューは、例外を判断するための補助的な証拠にとどまります
(`skills/local/delivery-common/references/risk-tier.md` の "Select the security
review")。リカバリーの順序は、1 回の再試行、ユーザーが指定するルート、ユーザーの例外
です。

delivery が使うローカルの Codex モデルは既存コードのセキュリティレビューを拒否する
ことがあり、これまでのリカバリーではユーザーが指定したルート、つまり
`change-security-review` を実行する Claude サブエージェントを使ってきました。GitHub
上のホスト型 Codex コネクターには、`@codex security review` というコメントで起動する
別のレビュー種別があります。そのサマリーコメントのマーカー
`<!-- codex-review-state:v1 {...} -->` には、`code_review` と並んで
`security_review` スロット (`status`、`commit_sha`、`has_any_findings`、
`has_unresolved_findings`) があります。PR #449 ではこのスロットはすべて `null` で、
ホスト型サイクルは `code_review` だけを読みます
(`skills/local/github-pr-codex-review-cycle/SKILL.md` の手順 4)。
[#450](https://github.com/daisukekobayashi/dotfiles/issues/450) は、ホスト型
セキュリティレビューの試行と、delivery がそれを数えてよいかの決定を求めています。
その delivery 依頼では、Codex と Claude Code に組み込まれたセキュリティレビュー機能の
確認も求められました。

### 調査した機能

2026-12-15 にベンダーのドキュメントとインストール済みの CLI から読み取りました。
このリポジトリに対するレビューは実行していません。

- **ホスト型 Codex Security Review。** プルリクエストに `@codex security review` と
  コメントして依頼するか、PR のオープン時、push のたび、コードレビューの実行時に自動で
  実行します。実行中は Codex がリアクションを付け、報告しきい値以上の指摘だけを投稿
  します (手動依頼の既定は Medium 以上、自動は High と Critical)。しきい値を満たす
  問題がなければ指摘は投稿されず、完全なレポートは Codex のタスクの Security Report
  タブに残ります。ドキュメントは、空の結果を「指摘なしで完了した」と読む前に、タスクの
  状態と完全なレポートを確認するよう求めています。設定された脅威モデルを使い、なければ
  レビューのたびに作り直します。ChatGPT の Enterprise、Business、Edu、Pro で使え、
  Plus では使えません。指摘はプルリクエストの公開範囲を引き継ぎます。
  ([Security Review](https://learn.chatgpt.com/docs/security/security-review))
  サマリーマーカーについての記述はありません。
- **Codex CLI の `review` と `/review`。** 未コミットの変更、ベースブランチ、コミット
  に対する一般的なレビューです。`codex review --help` にセキュリティ用のモードは
  ありません。拒否するのと同じローカルモデルで動きます。
- **Codex Security プラグインと CLI。** Codex の `/plugins` から入れるプラグインは、
  `$codex-security:security-diff-scan` で変更セットをレビューします
  ([Review code changes for security](https://learn.chatgpt.com/docs/security/plugin/code-changes))。
  単体の `@openai/codex-security` CLI は `--diff <base> --head <head>` で差分を
  スキャンし、`SECURITY.md` をナレッジベースとして受け取り、`report.md`、
  `findings.json`、`coverage.json` と、base と head を記録する `scan-manifest.json`
  を書き出します。終了コードは、完了が `0`、設定した重大度の指摘があれば `1`、失敗が
  `2` です
  ([CLI quickstart](https://learn.chatgpt.com/codex/security/cli)、
  [Run security reviews from the CLI](https://learn.chatgpt.com/use-cases/run-security-reviews-from-the-cli))。
  新たにインストールするツールで、ユーザーの権限で承認を待たずに動き、一部の依頼には
  Trusted Access for Cyber が必要です。
- **Claude Code の `/security-review`。** 組み込みコマンドで、ブランチと origin の
  デフォルトブランチとの差分をレビューし、`origin` リモートを必要とします
  ([Commands](https://code.claude.com/docs/en/commands))。そのプロンプトは確信度の
  高い、新たに入った問題だけを報告し、サービス拒否とディスク上のシークレットを対象外に
  します
  ([コマンドファイル](https://github.com/anthropics/claude-code-security-review/blob/main/.claude/commands/security-review.md))。
  レポートファイルは書きません。Pro、Max、Ultra と Console のアカウントで使えます
  ([Automated security reviews in Claude Code](https://support.claude.com/en/articles/11932705-automated-security-reviews-in-claude-code))。
- **`anthropics/claude-code-security-review` GitHub Action。** `pull_request` で
  Anthropic の API キーを使って実行し、行単位のレビューコメントを投稿します。README は、
  プロンプトインジェクションへの対策がなく、信頼できる PR のレビューにだけ使うよう
  述べています
  ([README](https://github.com/anthropics/claude-code-security-review))。

`change-security-review` は記録された base の `SECURITY.md` を読み、各指摘に
`introduced`、`worsened`、`pre-existing` のタグを付け、delivery がチェックする
レポートファイルを返します
(`skills/local/change-security-review/SKILL.md`、
`skills/local/delivery-common/references/report-handoff.md`)。

## 決定

ホスト型 Codex セキュリティレビューは、`risk-tier.md` がすでに定めるとおり補助的な
証拠にとどまり、必須の `change-security-review` についてユーザーが指定できるルートには
しません。ルート、レビュアー、tier のルールは変えません。以下の試行の計画と結果の
分類は試行の前に定めたもので、その後に結果と理由を記します。

- **試行。** この ADR を含むプルリクエストの公開済み head で、その head のホスト型
  コードレビューのラウンドが終わったあと、ユーザーがプルリクエストと head を承認した
  場合に限り、`@codex security review` を 1 回実行します。次を記録します。
  - 既存の 120 秒の確認ウィンドウ内に、条件を満たす Codex の `eyes` リアクションが
    付くか (`skills/local/github-pr-review-request/references/codex.md`)
  - 30 分以内に、トリガーより後に更新されたサマリーマーカーが、
    `security_review.status` `completed` と、公開済み head の完全な SHA に等しい
    `commit_sha` を示すか、およびその他のフィールド
  - Codex がプルリクエストに投稿する内容
  - Security Report タブにある Codex タスクの状態と指摘の数 (ユーザーが読んで報告
    したもの)
- **実行できなかった場合。** 確認がない、機能が使えないという返信がある、または期限
  までに完了したマーカーがない場合は、試行は実行できなかったものとし、その観察をここに
  記録します。
- **完了を確認できなかった場合。** 完了したマーカーの `commit_sha` が公開済み head の
  完全な SHA でない場合、またはユーザーが報告したタスクの状態が完了でないか読めなかった
  場合は、完了を確認できなかったものとします。この結果を、試行が実行できたと記録する
  ことはありません。
- **実行できた場合。** 期限内に公開済み head の完全な SHA で完了したマーカーがあり、
  ユーザーが報告したタスクの状態も完了であるときに限り、試行は実行できたものとします。
  試行の結果には、マーカーとタスクの状態を分けて記録し、完了を確かめた合図を明記します。
- 実行できた場合以外の結果がマージを止めることはなく、再試行はユーザーが求めたときに
  1 回だけ行います。
- **見直しの条件。** このプルリクエストの差分にはコードがないため、試行で分かるのは
  トリガー、確認、マーカー、head との結び付きで、指摘の見え方はおそらく分かりません。
  ホスト型レビューをルートにする決定の前に、コードを含むプルリクエストで指摘を観察する
  フォローアップを行います: [#456](https://github.com/daisukekobayashi/dotfiles/issues/456)。

### 試行の結果

[PR #454](https://github.com/daisukekobayashi/dotfiles/pull/454) で、ホスト型
コードレビューのラウンドが指摘なしで終わったあと、ユーザーが試行を承認し、
2026-12-15T08:00:36Z に公開済み head `82a473bbc263af044b7879c2017555684e42385e` で
`@codex security review` を投稿しました。

- **確認。** `chatgpt-codex-connector[bot]` が 7 秒後に `eyes` リアクションを付け、
  レビューが終わると外しました。
- **マーカー。** サマリーコメントの `security_review` スロットは、トリガーの約 2 分後に
  `running` から `completed` になり、どちらの状態でも `commit_sha` は公開済み head の
  完全な SHA でした。`has_any_findings` と `has_unresolved_findings` は完了後も `null`
  のままでした。同じコメントには 2 つ目のマーカー
  `<!-- codex-security-review:v1 {...} -->` が加わり、`headSha` は head に等しく、
  `status` は `completed`、`blockingSeverityThreshold` は `P0`、`mergeGateEnabled` は
  `false` でした。
- **投稿された出力。** 受領コメントは "Security review completed. No security issues
  were found in this pull request." と述べ、レビューしたコミットを head の先頭
  10 文字で示し、"Only the user who started this review can view" とされるレポートへの
  リンクを載せ、この機能を "an experimental Codex feature" と呼んでいました。その後
  bot はプルリクエストに `+1` リアクションを付けました。レビュー、レビューコメント、
  スレッドは作られませんでした。
- **ユーザーが報告したタスクの状態。** レビューを始めたユーザーがレポートのリンクを
  開くと ChatGPT のトップページに移り、レポートもタスクの状態も見えませんでした。
  指摘があるときだけレポートのページができるというユーザーの推測は未検証です。

上の結果の分類では、この試行は**完了を確認できなかった**ものです。マーカーは公開済み
head の完全な SHA で完了しましたが、タスクの状態を読めませんでした。試行が実行できたとは
記録しません。

### 理由

- 完了したセキュリティレビューでも `has_any_findings` が `null` のままなので、
  「指摘なし」という結果を照らし合わせる指摘の数がマーカーから得られません。
- 完全なレポートを読めませんでした。一方でベンダーのドキュメントは、空の結果を指摘なしで
  完了したと読む前に、タスクの状態と完全なレポートを確認するよう求めています。
- 試行の差分はこの ADR だけだったため、ホスト型セキュリティレビューの指摘の見え方は
  観察できていません。これは [#456](https://github.com/daisukekobayashi/dotfiles/issues/456)
  で扱います。
- ホスト型レビューのポリシーは設定された、または作り直された脅威モデルで、
  `change-security-review` が適用する記録された base のこのリポジトリの `SECURITY.md`
  ではありません。

### #450 の未解決の問い

- **提供状況。** リサーチプレビューのこのレビューは 2026-12-15 時点でこのアカウントで
  使え、受領コメントは実験的な機能と呼んでいます。提供状況は変わりうるので、これも
  依存しない理由の一つです。
- **レポートの受け渡し。** ホスト型の結果は delivery のレポートチェックを満たせません。
  ローカルのレポートファイルがなく、完全なレポートも読めませんでした。

## 検討した選択肢

- **ホスト型レビューをユーザーが指定できるルートにする。** 上の理由で採らない:
  マーカーはルートに必要な完了と完全な head との結び付きを示しますが、指摘の数を
  示さず、完全なレポートは Codex に残って読めない一方で、delivery はローカルの
  レポートファイルをチェックします。
- **Claude Code の `/security-review` をルートにする。** 採らない: 記録された base
  ではなく origin のデフォルトブランチとの差分を取り、`SECURITY.md` を読まず、
  このリポジトリの `SECURITY.md` が資格情報を資産に挙げているのにディスク上の
  シークレットを対象外にし、レポートを書きません。Codex が拒否したときにユーザーが
  指定できるルートとしては、`change-security-review` を実行する Claude サブエージェントが
  すでにあります。
- **Claude Code の GitHub Action。** 採らない: 新しいワークフローと API キーの
  シークレットが必要で、信頼できるプルリクエスト専用です。
- **Codex Security の CLI またはプラグインをルートにする。**
  [#455](https://github.com/daisukekobayashi/dotfiles/issues/455) に先送りする: ローカルのレポートと base と head のマニフェストは、ホスト型レビューより
  delivery のレポートチェックに合いますが、新たにインストールと承認が必要なツールで、
  ローカルモデルと同じように拒否するかは分かっていません。
- **Codex の `review`。** セキュリティレビューではなく、拒否するモデルで動きます。

## 影響

- `risk-tier.md`、ホスト型サイクル、レビュー依頼のリファレンスは変わらず、ホスト型
  サイクルは引き続き `code_review` だけを読みます。後でホスト型レビューをルートにする
  決定をする場合は、その変更で `security_review` マーカーの契約をテストで固定します。
- ホスト型セキュリティレビューの指摘があれば、このリポジトリですでにホスト型コード
  レビューの指摘がそうであるように公開されます。この試行では指摘は投稿されませんでした。
