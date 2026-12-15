---
status: proposed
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

提案中です。試行の結果と最終的な決定は保留しています。

- **暫定ルール。** この ADR が採択されるまで、ホスト型 Codex セキュリティレビューは、
  `risk-tier.md` がすでに定めるとおり補助的な証拠にとどまります。ルート、レビュアー、
  tier のルールは変えません。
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
  フォローアップを行います: _フォローアップ issue は未作成_。

### 試行の結果

_試行待ち。_

### 最終的な決定

_試行待ち。_ 決定は、ホスト型セキュリティレビューを補助的な証拠のままにするか、
ユーザーがリカバリーのルートとして指定でき、head の一致、完了の合図、指摘の扱いについて
定めた条件の下でその結果を `completed` と数えるかのどちらかです。

## 検討した選択肢

- **ホスト型レビューを今すぐ数える。** 現時点では採らない: 完了の合図も head との
  結び付きもまだ観察されておらず、ドキュメントはマーカーを説明しておらず、完全な
  レポートは Codex に残る一方で、delivery はローカルのレポートファイルをチェック
  します。
- **Claude Code の `/security-review` をルートにする。** 採らない: 記録された base
  ではなく origin のデフォルトブランチとの差分を取り、`SECURITY.md` を読まず、
  このリポジトリの `SECURITY.md` が資格情報を資産に挙げているのにディスク上の
  シークレットを対象外にし、レポートを書きません。Codex が拒否したときにユーザーが
  指定できるルートとしては、`change-security-review` を実行する Claude サブエージェントが
  すでにあります。
- **Claude Code の GitHub Action。** 採らない: 新しいワークフローと API キーの
  シークレットが必要で、信頼できるプルリクエスト専用です。
- **Codex Security の CLI またはプラグインをルートにする。** フォローアップ issue に
  先送りする: ローカルのレポートと base と head のマニフェストは、ホスト型レビューより
  delivery のレポートチェックに合いますが、新たにインストールと承認が必要なツールで、
  ローカルモデルと同じように拒否するかは分かっていません。
- **Codex の `review`。** セキュリティレビューではなく、拒否するモデルで動きます。

## 影響

- `risk-tier.md`、ホスト型サイクル、レビュー依頼のリファレンスは、最終的な決定で
  ホスト型レビューをルートにしない限り変わりません。ルートにする場合は、その変更で
  `security_review` マーカーの契約をテストで固定します。
- 試行の指摘があれば、このリポジトリですでにホスト型コードレビューの指摘がそうである
  ように公開されます。
