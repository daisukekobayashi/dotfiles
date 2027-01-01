# Skills Profile 設計

このドキュメントは、この dotfiles リポジトリで予定している skill 管理モデルを記録するものです。

## 目的

- global に見える skill を小さく保つ。
- リポジトリ固有の作業には project scope の skill を使う。
- よく使う skill 群は dotfiles 内で curated profile として管理し、リポジトリごとに再調査しなくて済むようにする。
- 外部 skill はできるだけ公式の `skills` CLI の挙動に寄せる。
- 自作 local skill の正本は dotfiles に置く。

## Scope

### Project Scope

Project scope は、通常のリポジトリ作業で使う基本形です。

Git リポジトリ内のどこから実行しても、`git rev-parse --show-toplevel` でリポジトリ root を解決します。

想定コマンド:

```sh
~/.dotfiles/setup.sh skills --scope project --profile office
~/.dotfiles/setup.sh skills --scope project --profile base,github --agent codex
~/.dotfiles/setup.sh skills --scope project --profile base,azure-devops
~/.dotfiles/setup.sh skills --scope project --profile workbench
~/.dotfiles/setup.sh skills --scope project --profile base --copy
```

```powershell
.\setup.ps1 skills --scope project --profile base
.\setup.ps1 skills --scope project --profile base -Copy
```

Project scope では `--profile` を必須にします。未指定の場合は、暗黙の default を入れずにエラーにします。

外部 skill は、project 外の private なステージングディレクトリで公式の `skills` CLI を実行してインストールし、生成された `skills-lock.json` と agent skill ディレクトリを project に移動します。

自作 local skill は `skills-lock.json` には入れません。dotfiles から、選択した agent の project skill ディレクトリへ symlink します。

Project scope の出力:

```text
repo/
  skills-lock.json          # 外部 skill 用。skills CLI が生成
  .agents/
    skills/                 # Codex project skills
    skills-profile.json     # dotfiles 独自の profile metadata
  .claude/
    skills/                 # Claude Code project skills
```

`.gitignore` は自動更新しません。`.agents/skills/` と `.claude/skills/` は生成物または link 先なので、通常は ignore 候補であることだけをログで案内します。

### User Scope

User scope は通常のリポジトリ向けではなく、dotfiles の bootstrap 用の特殊な mode です。

`./setup.sh skills` は user scope のコマンドとして維持し、次と同等に扱います。

```sh
./setup.sh skills --scope user --profile base --agent codex --agent claude-code
```

User scope では dotfiles 管理の user skill view を 1 つ作り、ユーザーの agent config ディレクトリからそこへ link します。

```text
~/.dotfiles/.agents/user/skills/
~/.dotfiles/.agents/user/skills-profile.json
~/.agents/skills  -> ~/.dotfiles/.agents/user/skills/
~/.claude/skills  -> ~/.dotfiles/.agents/user/skills/
```

`synced/` 配下の外部同期スキルは user skill view の再生成時に引き継ぎます。プロファイル管理のスキルは選択した構成で再生成します。`synced` と `anthropic-skills` は大文字小文字を問わず予約名です。どちらかを local skill または external skill として宣言した profile は、どの scope でも `profile validate` とインストールが `Invalid or reserved skill name: <name>` で失敗します。インストールがどちらかの名前 (大文字小文字を問わない) のトップレベル entry を生成した場合、user scope では `skill entry collision in user staging: <entry> (<source>, reserved name)` で失敗して user view を入れ替えず、project scope では `skill entry collision in project install: <entry> (<source>, reserved name)` で失敗して project を復元します。

User profile を変更した場合は、profile の組み合わせごとに別 view を持つのではなく、この 1 つの user skill view を作り直します。選択した profile は `skills-profile.json` に記録します。

Codex の user skill は、OpenAI の Codex skills docs に合わせて `$HOME/.agents/skills` を使います。`skills` CLI 側の global Codex path が異なる場合でも、それには依存しません。

## 自作スキルの更新とロールバック

[仕様レビューと推薦の一括切替](skill-composition.ja.md#task-triage-に移行するには)では、
ソースを変更する前に専用の手順を確認してください。先に旧ソースを消すと、
両ホストで旧名のリンクが切れることがあります。スキルだけを導入してもホストのルールは
更新されません。切替前にルールの配布元と導入先を退避します。シェル版セットアップは
`~/.codex/AGENTS.md` と `~/.claude/CLAUDE.md` を合成します。名前付き環境でも Codex の
`AGENTS.md` と Claude Code の `rules/10-claude.md` のリンクやコピーを確認します。

dotfiles の更新前に、現在のコミットとセットアップ時のコマンドを控え、
ローカルの編集は別に保存します。プロジェクトのセットアップは選択したコピーを
置き換え、編集済みの管理コピーについてはバックアップ先を表示します。

1. 同じチェックアウトを更新します。既存の自作スキルへのリンクには変更がすぐ
   反映されます。コピーの場合や選択内容が変わる場合は、導入先のプロジェクト
   ごと、またはユーザー環境でセットアップを再実行します。前回と同じ scope、
   profile、agent、コピー設定を使い、廃止された `beads` は外します。
   `beads` だけを使っていた場合は、再実行前に利用可能な profile を選びます。
2. 元に戻すには、同じチェックアウトを以前のコミットに戻します。コピーの場合や
   選択内容を変えた場合は、元のコマンドを再実行します。dotfiles を戻すだけでは、
   外部スキルの版は固定されず、ローカルの編集も復元されません。
3. 更新後もロールバック後も、管理コピーを使う[名前付きの Claude 環境](claude-environments.md#refresh)
   ごとに dotfiles から `./setup.sh claude --env NAME` を実行します。ユーザー用の
   スキル設定だけでは、選択したスキルの既存コピーは更新されません。ローカルだけの編集は
   残ります。競合したら編集内容を退避し、差分を調整してから再実行します。
   各導入先でスキルと共有の参照先が選んだ版に対応することを確認します。

## Dotfiles Layout

目標の layout:

```text
skills/
  local/
    pr-create/
    pr-publish/
    pr-review/
    task-create/
    task-start/
    ...
  profiles/
    base.json
    github.json
    office.json
    azure.json
    azure-devops.json
    frontend.json
    browser.json
    data.json
    docs.json
    workbench.json
```

自作 skill は `skills/local/<name>` に置きます。

### スキルのソースを役割別に分けるべきか

平坦な配置を維持し、[役割別の索引](skill-composition.ja.md#ローカルの責務)と
[分類をまたぐ参照一覧](testing.md#cross-group-references)を使うことを推奨します（#610）。
たとえば [pr-create](../skills/local/pr-create/SKILL.md)（Capability）から、
選択したサービスの [GitHub](../skills/local/github-common/references/pr-create.md)
または [Azure DevOps](../skills/local/azure-devops-common/references/pr-create.md)
のガイド（Provider）と、ブランチ名を調べる
[共有スクリプト](../skills/local/delivery-common/scripts/check-branch-name.mjs)
（Policy）をたどれます。ここでのリンクは保守者向けのソース参照です。
フォルダを分けると同じ役割のスキルをファイル一覧で探せますが、この例は依然として
3 つの役割にまたがります。複数の役割を兼ねるスキルもあります。
今回確認したのは目的のファイルにたどり着けるかで、探索時間は測っていません。

4 案とも公開名と Codex・Claude Code の平坦な配布形態を維持します。
依頼とローカルのリモートからサービスを決め、呼び出し元と同じインストール先で、
プロファイルやバンドルの記録があれば照合します。必要な対象が欠落、除外、
古い状態、または所属不明なら停止します。別のカタログやサービスからは補いません。

| 案 | ガイドと共有チェックの探し方 | 負担と失敗条件 |
| --- | --- | --- |
| 平坦なソース | 選択したサービスの共通パッケージを名前で見つけ、`references/pr-create.md` を開く。スクリプトは相対参照を使う。 | 名前から探しやすい。リンクをそのままたどると選択したカタログの外に出る場合がある。 |
| 平坦なソースと役割別索引 | 解決方法は同じ。索引で責務と関連する呼び出しも確認できる。 | 項目の変更時に分類表を更新する。配布の変更は不要。 |
| ソースだけ階層化し平坦に配布 | 公開名を一つのソースフォルダに対応付け、選択分を同じ階層に並べてから従来の方法で探す。 | 階層化したソースへの直接リンクでは相対参照が壊れる。コピーには更新が必要。階層に合わせて参照を書き換えるだけでは平坦なコピーが壊れる。 |
| スキル名と内部パス | 両方の対象が同じカタログに属することを確かめてから各パッケージ内をたどる。 | 読み手、スクリプト、export で所属とパス解決の規約を共有する必要がある。名前だけでは依存が同梱されない。解決器は追加していない。 |

#### 比較の再現

POSIX 環境の Node 24 でリポジトリ直下から
`node setup/test/fixtures/skill-layout.mjs` を実行します。
[実験](../setup/test/fixtures/skill-layout.mjs)は一時ディレクトリを使います。
`30f496f22e88` の入力で次を確認しました。

- ローカル 60 件を #609 の主な役割ごとに配置し、参照は書き換えません。
  移動前に [export の解析処理](../setup/src/skills-export.ts)が他のローカルスキルへ
  解決した相対参照を出現ごとに数えます。各スキル直下の `evals/`、未解決、
  カタログ外、同一スキル内の参照は除外します。重複も数え、アンカーは無視します。
  **36 ファイル 142 件のうち、29 ファイル 113 件が失敗**しました。
  階層化したソースと、そこへの平坦なディレクトリリンクをそのままたどる場合で
  失敗箇所は一致しました。全件を含む平坦な一覧で先にパスを正規化すると
  142 件すべてに到達しました。デバイス番号と inode で同一性を確認しています。
- 参照元と参照先の組で重複を除いた export の直接依存は 59 組で、
  分類をまたぐものは 30 組です。別に集計した[呼び出し記録](../setup/test/skills-current.mjs)は
  33 件で、分類をまたぐものが 17 件、同じ分類が 11 件、外部が 5 件です。
  いずれも文章に書かれた前提条件をすべて列挙するものではありません。
- 階層化後のソースでは[現行のプロファイル解決](../setup/src/skill-profiles.ts)が
  GitHub の構成を拒否しました。リンク経由の `pr-create/../delivery-common` は
  Policy 配下の対象を Capability 配下で探してしまいます。逆に、現行の平坦なソースへ
  リンクした GitHub 単独の一覧では、直接たどると**未選択の** `delivery-common` に
  到達し、先に正規化すると見つかりません。存在だけでは所属を判定できません。
- 平坦なソース、階層化後のソースへのリンクを先に正規化した場合、そこから
  `base` 込みで平坦にコピーした場合、現行ソースから各サービスを単独で実際に
  export した場合で、両サービスの指定と対応するガイドを確認しました。
  入口、ガイド、スクリプトの内容をバイト単位で照合し、正規化したパスで
  スクリプトを実行しました（`test/layout` は終了値 0、`-x` は 3）。

プロファイルで選ばれるローカル件数は `base` なし／ありの順に、GitHub 15／58、
Azure DevOps 11／54、両方 16／59 です。各サービスを単独で export すると
`delivery-common` と `worktree-runtime-cleanup` が加わり、17 件と 13 件になりました。
`base,github` から `delivery-common` を除外すると失敗しました。
`github` から `github-common` の除外は成功し、名前で指定するガイドがないまま
`pr-create` が残りました。この場合は操作を停止します。export の依存検査だけでは
利用できるか判断できません。

#### 移行を再検討する前に

ユーザー共通の一覧と各プロジェクトの一覧は個別に更新が必要です。
ガイドの編集は直接リンクに即時反映され、ソースの移動で元のリンクは切れました。
コピーではどちらの場合も元のファイルが残りました。コピーと export は更新時に
作り直します。平坦な別名リンクをソースに置く方法はソース検証で拒否されます。

索引では探せない例が出たときに移行を再検討します。まず分類をまたぐ一経路を
隔離した平坦な配布先で試します。Codex と Claude Code の新規セッションでの
検出、ユーザーとプロジェクトの優先順位、実際のパス処理、スクリプト実行、
復旧後の再読込と、Windows のリンク動作は未確認です。
移動前にプロファイル解決、export、パスを扱うテストを一緒に対応させます。
記録したベースの[機微パス](../AGENTS.md#delivery-sensitive-paths)も両配置で確認します。
たとえば `Capability/` を挟むと Markdown の除外が効いたまま、
`skills/local/pr-create/SKILL.md` の明示指定から外れます。先に新旧両パスを対象にします。
復旧時はソース、セットアップ、ポリシーを一緒に戻し、各導入先を元のプロファイル、
エージェント、コピー設定で再生成します。以前のバンドルとルールをバックアップから
戻し、両ガイドとスクリプトを再確認します。

### GitHub ワークフローの構成

Issue の仕事には、必要に応じて `task-create`、
`task-triage`、`task-spec-review`、`task-start` を使います。
`start` は独立した worktree を準備し、実装まで進めます。
`worktree-cleanup` は安全確認と承認を経て、完了した仕事のローカル
worktree とブランチを削除します。リモートブランチの先頭がマージ済み PR の
head と一致する場合は、その削除も提案します。

`pr-create` は公開済みブランチから PR を作成または再利用し、
`pr-publish` は検証・commit・push・PR 作成を担当します。
`$pr-review 41` または `/pr-review 41` で読み取り専用のレビューを明示指定します。AI レビュー依頼は
`$github-pr-review-request #123 codex`、`copilot`、`both` で対象を指定します。
対象ごとの手順は、このスキルの `references/` に置きます。

`github-pr-publish-and-ai-review-request` は公開と両方へのレビュー依頼を
組み合わせます。`github-pr-codex-review-cycle` は公開、Codex への依頼、
1回のレビュー待機、`github-pr-ai-review-followup` による修正準備、検証済み
修正の公開、Writeback フェーズによる返信・解決を順に行います。修正後の
再レビュー依頼は自動では行いません。複合スキルは順序と引き継ぎを担当し、
個別の処理手順は基本スキルに集約します。

`task-delivery` は、独立 worktree、各 issue の `shared-understanding`、
`design-preflight-with-docs`、実装、
ローカルレビュー、PR の公開、hosted review の要否判定、承認後のマージと
ローカル cleanup を担当します。新しい hosted review を依頼するたびに、指定済みの
レビュアーと同じ系列が公開済み head をローカルでレビューしたかを確認します。
現在の PR の差分全体を直接、または focused follow-up を通じて確認済みなら依頼を
省略します。同じ head でも、PR のマージ先が変われば以前の確認は使えなくなります。
Codex のモデル ID が不明でも、確認済みの provider で系列を判定できます。
ユーザーやリポジトリが hosted review を毎回要求する場合は、その指示を優先します。Claude Code では
`/task-delivery GitHub issues 12 36`、Codex では `$task-delivery GitHub issues 12 36` のように
呼び出します。前提スキルを揃えるには `base,github` を使います。
同じデリバリーを `/agent-workflow delivery 12` のように
[名前を指定したワークフロー](skill-composition.ja.md#ユーザーがワークフローを指定する場合)としても実行できます。前提は同じです。
どちらのホストも `change-review` と `change-adversarial-review` スキルを使い、
それぞれ現在のホストの新しい subagent で実行して独立性の低下を報告します。
Claude Code での導入済み Codex plugin の `task` ランタイムなど、
別のツールはユーザーが明示的に指定した場合だけ使います。`change-review` は
読み取り専用で実行します。`change-adversarial-review` は、実行できる場合は各
finding を実際のコードでの実行で裏付けますが、それは信頼できる head、つまり
delivery 自身の作業か、直接呼び出しでユーザーが実行や証明を明示的に求めた
レビューの head に限ります。その場合、コーディネーターがレビュー対象の head で detached の
worktree をレビュー report の横に作り、reviewer はその中でだけ再現を実行します
（Codex は `repro-runs.md` の Trusted heads のルールどおりに起動します）。
コーディネーターは証拠をコピーしてから worktree を確認なしで削除し、finding に
基づいて行動する前に、新しい worktree で各証明コマンドを再実行します。外部の
pull request など、それ以外の head は実行なしの読み取り専用レビューになり、
信頼できない変更の審査はこの skill の対象外です。影響が worktree の外に出る
コマンドは実行しません。依存関係は lifecycle script を無効にして復元し、
コーディネーターは保存されたコマンドと再現ファイルを確認してから再実行します。各 finding は証明の状態を
報告するので、実行で示せない finding は捨てられずに `unproven` として残ります。
これらのルールと上限は `delivery-common` の `repro-runs.md` にあり、理由は
[ADR 0002](adr/0002-run-to-prove-isolation.ja.md) に記録しています。
ユーザーが一括フローを明示依頼した場合は preflight、local review、
PR サイクルへの委譲も含みます。自動検出だけではこれらを実行しません。
各 issue の worker が issue とコードを読み、shared understanding と、推奨回答つきの
preflight の質問を草稿にします。コーディネーターは草稿を検証し、issue ごと、
論点ごとに1つずつユーザーに質問します。subagent がユーザーに直接質問することは
ありません。worker が既定値で決めるのは実装上の戦術だけで、契約、境界、互換性、
セキュリティの判断は質問として返し、選んだ既定値はすべて報告します。delegation
が使えない場合は、コーディネーター自身が草稿を作って質問します。
有用な指摘の修正後は上限内で再レビューし、再開用の進捗は追跡対象の文書に
混ぜません。マージと cleanup はそれぞれ対象を示して確認します。
ローカルのブランチレビュー前に行う checkpoint commit にも既存の承認条件を
適用します。単独の PR レビューサイクルは従来どおり1回のレビューを担当し、
繰り返しと最終的な完了確認は delivery スキルが担当します。

ローカルの `change-review` と `change-adversarial-review` は、OpenAI plugin の
レビューコマンドを移植したものが元になっており、現在は独自のレビュー規則を
含みます。各定義に出典と比較済みコミットを記録します。
明示起動限定の `change-security-review` は、両者と同じ対象選択と指摘タグを使い、
OpenAI の `codex-security` の diff レビュー手順を参考に、変更が持ち込む悪用可能な
脆弱性を確認します。レビュー対象の base に `SECURITY.md` があれば、脅威モデルの
ポリシーとして読みます。
3つのレビューはいずれも、base のルートに `REVIEW.md` があればレビュー方針として読みます。
通常レビューと adversarial レビューでは重点の絞り込みや対象外パスの指定に使えますが、
sensitive path を対象外にしたり、material やセキュリティの基準を下げたりはできません。
delivery フローでは、変更のリスク tier が High のとき、
または diff が sensitive path に触れるときに3番目のローカルレビューとして実行します。
リポジトリはルートの `AGENTS.md` の `## Delivery sensitive paths` セクションで、
既定の sensitive path を追加または除外できます。`.agents/workflows/` のプロジェクト用ワークフローは agent instruction files として既定で sensitive になり、同じセクションで除外できます。このリポジトリは、エージェントの権限を与える、制限する、またはゲートするファイル（commit、push、merge、cleanup、リモートへの書き込みの承認、読み取り専用の制限、コードの実行、permission、allowlist、hook のルール、tier とセキュリティレビューの選択）と、エージェントの設定をインストールするか、リモートのコンテンツを取得または実行する setup コードだけを sensitive に残します。ルートの `SECURITY.md` は公開リポジトリの読者を攻撃者に、個人情報を資産に挙げ、ルートの `REVIEW.md` はその情報の公開や、`exclude` エントリに一致し `add` エントリに一致しないファイルへの新しい権限ルールの追加を material な欠陥とします。
`delivery-common` のリスク tier（Low、Medium、High）は作者ではなく変更から決まり、
tier ごとの1つの表でレビューの量を決めます。preflight の深さ、ローカルレビューの reviewer と
ラウンド上限、hosted レビューのラウンド数、マージと cleanup の確認をまとめるかどうか、
PR 公開前とマージ確認時に提示する推奨の人間レビュー（AI のみ、1名、複数名）です。
Low の変更は短い preflight の読み上げ確認、`change-review` のみ、hosted レビューは最大1回、
PR のマージと事前に確認した cleanup 対象を1度にまとめた確認になり、Medium と High は
2つの reviewer によるローカルレビューを続けます。delivery の中で記録された最も重い tier が
適用され、手順が途中で軽くなることはありません。tier は PR 本文には書かず、push、マージ、
cleanup の明示的な承認はどの tier でも必要です。Matt Pocock 版の `code-review` は規約・仕様の2軸で
確認したい場面向けに残し、delivery の標準レビューには使いません。

外部 skill 用の pool/catalog ファイルは追加しません。Profile が curated external skill group の正本になります。

Root の `skills-lock.json` は、この移行後は global な全 skill catalog としては扱いません。dotfiles リポジトリ自身で project-scoped skill が必要な場合は、他の project と同じように root の `skills-lock.json` を生成します。

### Delivery ポリシーの階層

delivery スキルは、共通のポリシー層と薄いプロバイダー別アダプターに分けます。

- `delivery-common` は、両方のプロバイダーに共通する delivery のポリシー、つまり
  何を、いつ、どの深さで行うかの置き場所です。リスク tier、レビューの選択、
  完了とマージのゲート、人間レビューの推奨と承認が必要になる時点が含まれます。
- `task-delivery` は対象ごとにサービスを固定します。`github-common` または
  `azure-devops-common` の `references/task-delivery.md` が、各フェーズをそのプロバイダーでどう実行するかを
  担当します。公開、API や CLI の呼び出し、ホスト側のレビューサイクル、
  Work Item のリンクや状態遷移などのプロバイダー固有の状態が含まれます。共通の
  ポリシーは書き直さずに `delivery-common` を参照し、承認は `pr-publish` など
  呼び出す各スキルに委ねます。承認ルールはそれぞれのスキルが持ちます。
  hosted レビューのラウンド上限を含む tier ごとのレビュー量は、リスク tier の表にある
  共通のポリシーです。Codex のトリガーや material な差分の判定のように、hosted
  レビューの実行方法と差分に次のラウンドが必要かの判断は、プロバイダーの手順に残します。
- Publish は PR 作成を `pr-create` に委任します。作成・再利用・停止の判断を共通化し、
  読み取り、書き込み、結果の照合は各サービスの `references/pr-create.md` が担当します。

`delivery-common` は、Worker Dialogue（start スキルによる worker の割り当て、worker が
shared understanding と design preflight を草稿にし、コーディネーターがユーザーに
質問する流れ、preflight と実装への引き継ぎ）、ローカル
レビュー手順（snapshot の固定、follow-up 候補の記録を含む指摘の評価、focused
follow-up、reviewer の選択、ローカルレビューの full review への切り替え条件、完了
条件、ラウンドの数え方と上限、head と coverage の記録）、リスク tier、Delivery
Completion（進捗記録、再開、公開前とマージ確認時に示す decision summary、公開後の
公開 head の確認と次への進行、マージ確認で示す内容、delivery の上限と
停止条件、最終報告と `Complete` の条件、delivery 終了時の follow-up 候補の報告と
作成）を持ちます。その `SKILL.md` では、hosted レビューの実行方法と承認は呼び出し
元のワークフローが持つとしています。その Delegated Authorization の節は、呼び出し元が
ユーザーの依頼、正確な対象、既存の承認を呼び出すスキルに渡す方法を1か所で定めます。
両方のプロバイダーの PR スキル、レビュー依頼スキル、`task-delivery` はこれにリンクし、
それぞれ自身の承認モデルを持ちます。その Missing Prerequisites の節は、必要な
スキル、reviewer、ツールが欠けているとき、それを必要とするフェーズを対象の task
について止めてブロッカーとして報告し、インストール、代替、省略はしないことを1か所で
定めます。`task-delivery` とローカルレビュー手順はこれにリンク
します。必要なセキュリティレビューに対するユーザーの head ごとの例外は
[Risk Tier](../skills/local/delivery-common/references/risk-tier.md#select-the-security-review)
が定めます。その Optional Workflows の reference は、もう1つの例外を1か所で定めます。
optional workflow はインストールされていてトリガーが成り立つときに実行し、それ以外は
理由を添えて `not run` と報告してフェーズを続けます。共通の上限（トリガーと tier
の条件、各 workflow はレビューした head またはフェーズの入力ごとに1回まで、時間の上限、ローカル
レビューのラウンド上限の内側で数える、ユーザーの上限や opt-out を優先する）に従い、
registry に各 workflow を載せ、各 worker summary は `Optional workflows:` に
その状態を書きます。その Phase Delegation の reference は、実装後のコンポーネントスキルの
呼び出し（公開、hosted レビューのサイクル、cleanup の事前確認、cleanup）を
コーディネーターがエージェントに渡し、ユーザーとの対話、指摘の評価、マージは自身で
持つことを1か所で定めます。`task-delivery` はこれにリンク
します。共通の記述はプロバイダーに依存せず、task と
task の完了（task closure）という言葉を使い、呼び出し元のワークフローが項目を追加
する箇所を示します。各プロバイダーの手順は、GitHub の hosted レビューの結果や
Azure DevOps の Work Item 状態遷移の提案など、追加する項目だけをリンクの横に
書きます。

実装・修正の各チェックについて、配送は `Verification:` に `changed path run`
または `proxy only` と結果を記録し、未実行の場合は理由を示します。新規の
実装・修正レポートは呼び出し側が記録したラベル検査モードを初回確認と再開時に使い
ます。旧レポートは当時のモードで読み、未分類のカバレッジは不明として扱います。
対象の変更をカバーし、使用を許可された現在のプロジェクト固有の `verify-<app>` は
フェーズ入力ごとに1回、最大15分またはユーザーが指定した短い上限で実行できます。
該当するスキルがない場合は `not run: no project verification skill` を記録し、
通常のチェックを続けます。設計事前確認と検証のコミット前のキーは
`write-phase-input-key.mjs` を使い、非公開のタスク記録に入力を保存します。

プロジェクト固有のスキルの有無にかかわらず、[通常の検証](../skills/local/delivery-common/references/worker-dialogue.md#project-verification)
では許可済みのプロジェクトのツールで変更した動作を確かめます。worker は対象の版と
入力、操作、期待した結果と実際の結果、証拠の保存先、未確認の点とその理由を記録します。
証拠はタスクの worktree の外で非公開のまま保管し、後片付け後も残します。
delivery は公開した head に合わせて PR 本文の[検証結果の要約](../skills/local/delivery-common/references/completion.md#after-publication)
を更新します。画像やログなど証拠自体の公開には別途、明示的な承認が必要です。

共通の delivery ポリシーは `delivery-common` に置き、プロバイダー別の手順で書き直すことはずれとして扱います。両方のプロバイダーに当てはまるポリシー
変更は `delivery-common` を1回だけ編集し、`delivery-common/SKILL.md` の担当範囲の
記述と frontmatter の `description` もそれに合わせて更新します。片方のプロバイダー
にしかないポリシーはプロバイダー別の手順に残します。`task-delivery` は
再開時に記録されたブランチをコマンドで使う前に、共有の安全なブランチ名
チェック（[共有スクリプト](#共有スクリプト)）を実行します。再開のそれ以外の
手順は Delivery Completion に置き、shared understanding の状態の確認は Worker
Dialogue だけに置きます。

Azure DevOps 版との同等性を標準とします。`delivery-common` のポリシーは両方の
プロバイダーに自動的に適用されます。一方のプロバイダーでの変更が、もう一方の
スキルにもプロバイダー固有の変更を必要とする場合は、同じ issue と PR で行います。
Azure DevOps 側を後回しにできるのは、Azure DevOps の API やポリシーなど Azure 固有の
調査が必要な場合だけで、その場合も追跡用の follow-up issue を作成します。
意図的なプロバイダー差分は、ずれとして扱いません。意図的な差分は次のとおりです。

- Azure DevOps 版はホスト側 AI レビューサイクルを省いています。そのため、hosted
  レビューのラウンド上限、hosted 再レビューの条件、hosted 側の修正からローカル
  レビューへ戻る手順はありません。

`setup/test/skills-wiring-delivery.test.mjs` は `task-delivery` の共通リンクと
各プロバイダーの手順を確認します。

pstack の原則と任意の pstack workflow を共有 delivery ポリシーにどう組み込むかは
[ADR 0001](adr/0001-pstack-principles-in-delivery.ja.md) に、原則そのものの取り込み方は
[ADR 0004](adr/0004-adopt-pstack-principles-through-an-index.ja.md) に記録しています。
上記の記述は現在の動作です。

### 共有スクリプト

複数のワークフロースキルで繰り返す確認は、`skills/local/delivery-common/scripts/`
にスクリプトとして1つだけ置き、呼び出す各手順はそのスクリプトを実行する1行で
ルールを示します。この場所は `base` に含まれ、PR やクリーンアップなど
delivery 以外のスキルも使うため、スクリプトを呼ぶスキルを含む profile には
`base` が必要です。`base,github` または `base,azure-devops` を使います。

- スクリプトは Node の `.mjs` にします。setup がすでに `node` を必須としている
  macOS、Linux、Windows で動きます。
- 呼び出すスキルは自分のディレクトリからの相対パス
  （`../delivery-common/scripts/<name>.mjs`）でリンクします。スキルは並べて
  インストールされるため、リンクでもコピーでも解決できます。
- スクリプトや `node` がない場合や想定外の終了コードの場合は、呼び出し側の
  手順を止めます。確認なしの経路には戻りません。例外は次の節リーダーだけです。

`read-sections.mjs` は確認用ではなく、読むための道具です。`--skill` で渡したスキルの
指定した節だけを表示し、エージェントが指示ファイルを丸ごと開かずに済むようにします。
呼び出し側は、そのスキルの `Sections` 列を持つ表の行か、`<file>#<見出し>` を
指定します。`--part <n>` を付けると、1回の結果がホストの出力上限に収まり、最後の行で、
途中で元のファイルが変わったかどうかが分かります。表の形式、
オプション、終了コードはスクリプトの先頭に書いてあります。実行できない場合、呼び出し側は
同じ節をファイルから直接読みます。読む内容は省かれません。必要な節を読めないときは、
その手順を止めます。リーダーを使うのは、実際の手順で必須の読み込み量が減るスキルだけに
します。

`resolve-task-target.mjs` だけは置き場所が異なり、
`skills/local/triage-common/scripts/` にあります。両方のプロバイダー profile に
含まれるため、[単体で動く3つのスキル](#単体で動く読み取り系スキル)が `base` なしで
実行できます。`task-create`、`task-delivery`、`task-spec-review`、`task-start`、
`task-triage`、`pr-create`、`pr-publish`、`pr-review`、`worktree-cleanup` と
`agent-workflow` の `delivery` が、
最初にサービスへ接続する前、再開時、対象の変更後に実行します。作業場所の remote、
導入済みのガイド、profile または bundle の記録を読み、結果を1つの JSON で出力します。
`resolved` ならサービス、リポジトリ、ガイドを示し（終了コード 0）、それ以外は `ask`、
`conflict`、`unsupported`、`missing-guide` のいずれかです（終了コード 3）。
`--help` はオプションと判定を説明するだけで、判定結果は返しません。2 は使い方の
誤りで、その他の終了コードは確認を実行できなかったことを意味し、呼び出し側を止めます。
ネットワークには接続せず、push remote も選びません。`missing-guide` は、ガイドの
ファイルがないか、記録があるのにそのパッケージが載っていないことを示します。
古くなったコピーは検出しません。

認識するのは `github.com`、`*.ghe.com`、受け付ける形の Azure DevOps の URL です。
GitHub Enterprise Server、SSH の host alias、標準外のポートなど、ほかのホストでは
ホスト名を示して止まります。「gh-work は ghe.example.com」のように、どの GitHub ホスト
かを依頼に書くと、エージェントがその依頼に限り
`--github-host gh-work ghe.example.com` を渡します。設定は保存しません。
SSH の alias を使う remote への公開は、これまでどおり止まります。
`check-push-target.mjs` は、remote を指定した場合も URL のホスト名を比べるためです。
公開するには、remote の URL に実際のホスト名を使います。

プロバイダー profile だけでは `delivery-common` が入らないため、
`check-push-target.mjs` の URL 解析と、所有者名・リポジトリ名の規則を複製しています。
どちらも `mona_acme` のような Enterprise Managed Users の所有者のために、所有者名の
2文字目以降で `_` を受け付けます。公開とクリーンアップも同じです。
`setup/test/resolve-task-target.test.mjs` がスクリプトを検証し、違いがあれば
失敗します。変更するときは両方を同時に直します。

`check-branch-name.mjs` は**安全なブランチ名**を定義します。空でなく、
`[A-Za-z0-9/._-]` だけを使い、`-` で始まらない名前です。呼び出し側は各名前を
シングルクォートで囲んで `node <script> -- '<name>' ...` を実行し、ASCII の英字、
数字、`/`、`.`、`_`、`-` だけからなる名前だけをこのコマンドや他のコマンドに
書きます。それ以外の名前は何も実行せずに安全でないと扱います。PowerShell が
U+2018-U+201B もクォートとして扱うように、`'` 以外もクォートとして扱うシェルが
あるためです。先頭の `-` や今後のルールはスクリプトが判定します。終了コード 0
はすべての名前が安全、2 は使い方の誤り、3 は安全でない名前があること（それぞれ
stderr に出力）です。それ以外の終了コードは、`node` がスクリプトがないときに
返す 1 も含めて、確認を実行できなかったことを意味します。ホストのシェルが 3 以外
の非 0 を報告することがあるため（PowerShell は 1 を報告します）、安全でない場合
に処理を分ける呼び出し側は、stderr が1行以上の `unsafe branch name:` の行だけ
からなる非 0 の終了も安全でないと扱います。両プロバイダーの start、delivery、PR、Codex
レビューサイクル、クリーンアップの各スキルはブランチを確認し、
PR の作成と公開のスキルはベースまたはターゲットの
ブランチも確認します。Azure DevOps の `task-start` は、名前がその ASCII の
範囲外のとき、終了コード 3 のとき、stderr が1行以上の `unsafe branch name:` の
行だけからなる非 0 の終了のときだけ open PR の比較を飛ばし、それ以外の失敗では
止まります。worktree のパス、head owner（`pr-create` が独自のルールで確認）、PR の作成と公開以外
のスキルのベースブランチは、このスクリプトの対象外です。
`tests/check_branch_name.bats` がスクリプトをテストします。

`check-push-target.mjs` は**push 先のルール**を確認します。push するのは、
ユーザーが指定した remote か、リポジトリを指す唯一の remote だけで、
`<branch>:refs/heads/<branch>` の refspec を明示します。remote が複数あり指定が
ないときは、そのうち1つだけがリポジトリを指していても確認します。fork 構成では
`gh repo view` が親リポジトリを解決することがあり、一致する1つの remote が親で
ある可能性があるためです。確認すれば remote ごとの API 照会なしにすべての fork
構成を扱え、作成した PR の head リポジトリは引き続き `pr-create` が
検証します。呼び出し側は解決したリポジトリ（`--github <host> <owner>/<repo>` または
`--azure <org> <project> <repo>`）を渡し、スクリプトはローカルの git 設定と
remote の URL だけを読みます。`gh`、`az`、ネットワークは使いません。`resolve`
は1行目に remote を、GitHub では2行目に head の `<owner>/<repo>` を出力します。
Azure DevOps の URL は `azure-devops-common/references/context.md` の受け付ける
remote URL の形のいずれかである必要があります。指定された GitHub の remote は
ホスト上のどの `<owner>/<repo>` を指してもよく、それが head リポジトリになります。
指定された Azure DevOps の remote は、fetch とすべての push の URL が渡された
リポジトリを指す必要があります。`pre` と `post` は push の前後で
ブランチの upstream を確認します。push 自体はスキルの中で
`git push -u <remote> <branch>:refs/heads/<branch>` として見えるコマンドのまま
残し、承認や権限のルールが引き続き確認できるようにします。終了コード 0 は確認が
通ったこと、2 は使い方の誤り、3 は確認が失敗したことを意味します。`resolve` の後
では呼び出し側がユーザーに remote の指定を求め、`pre` と `post` の後では止めて
報告します。それ以外の終了コードは確認を実行できなかったことを意味し、push を
止めます。GitHub と Azure DevOps の公開スキル、GitHub で直接呼ばれた `pr-create`、
記録した remote がない状態で再開した `github-pr-codex-review-cycle` がこの
スクリプトを実行します。`tests/check_push_target.bats` がスクリプトをテストします。

`check-cleanup-targets.mjs` は `worktree-cleanup` の**リモートブランチ削除の確認**と
**クリーンアップ対象マニフェスト**を扱います。`remote` は、PR の head リポジトリが
fork でなく、push 先のルールで remote が解決でき、その remote が PR の head リポジトリを指し、
PR がマージ済み（Azure DevOps
では completed）で、ブランチが既定ブランチでも保護やポリシーの対象でもなく、
ほかの open な PR が使っておらず、`git ls-remote` が PR の head とちょうど一致する
ときだけリモートブランチの削除を提案し、lease に使う SHA を出力します。それ以外は
リモートブランチを残します。クリーンアップ対象マニフェストは、worktree、ローカル
ブランチ、そのリモートブランチの判定結果、`worktree-runtime-cleanup` の読み取り
専用の一覧が報告するプロセスと Compose プロジェクト（ボリュームを含む）、呼び出し
側が渡す実行時の一時ファイルのパスと、PR の head リポジトリを記録します。
`manifest` はこれを worktree の外の新しいファイルにモード 0600 の JSON で書き出し、確認のために対象を出力します。`--preview` を付けると、
マージとクリーンアップをまとめて確認するための、マージ前の Caller preview に
なります。`compare` はどの削除よりも直前にマニフェストを作り直し、確認済みの
マニフェストとの差分があれば失敗します。許容する差分は、ホストがマージ時に
削除したものなど、確認したリモートブランチがもう存在しない場合だけです。一覧を
実行できないときや stderr にエラーを出したときは、Caller preview とその compare では失敗し、それ以外では
未検証として報告し、確認時にも未検証だった場合だけ通ります。プロバイダーの情報は
呼び出し側が `gh` または `az` で調べて渡し、照会が失敗したらクリーンアップを
止めます。スクリプトは git、プロセス、Docker の状態だけを読み、`git ls-remote`
は自分で実行し、何も削除、停止、シグナル送信しません。終了コード 0 は確認が
通ったこと、2 は使い方の誤り、3 は確認が失敗したことを意味します。`remote` では
リモートブランチを残してクリーンアップを続け、`manifest --preview` と `compare`
ではクリーンアップを止めます。それ以外の終了コードは確認を実行できなかったことを
意味し、クリーンアップを止めます。`tests/check_cleanup_targets.bats` がスクリプトを
テストします。

### 推薦の呼び出し

この開発版では GitHub と Azure DevOps のどちらにも `task-triage` を明示します。
たとえば Codex なら `$task-triage GitHub github.com/example/demo`、
Claude Code なら `/task-triage Azure DevOps example/demo/export` です。
仕様1件の確認は Codex なら `$task-spec-review GitHub issue #7`、
Claude Code なら `/task-spec-review Azure DevOps Work Item 7` のように指定します。
どちらのホストでも両サービスを扱い、仕様の妥当性と着手可否を分けて報告します。

起票は自然文でも、`$task-create GitHub` や `/task-create Azure DevOps` と対象と内容を指定しても頼めます。
オフラインの下書きだけなら明示した対象を未検証のまま使えます。作成前に現在のリポジトリを
確認し、全件の案と関係を提示して明示確認を待ちます。対象や項目の変更時は改めて案を提示します。

作業場所の準備だけなら `$task-start GitHub issue #7 の作業場所だけ準備` や
`/task-start Azure DevOps Work Item 7 の作業場所だけ準備` と頼めます。
Start は自然文の依頼からも選べます。通常の助言はサービス単独で利用できます。
作業場所の準備や Azure PR のブランチ確認には `base` を含めます。必要な確認ができなければそこで止まります。

両 profile を選んでも各入口は1つです。`github-common` または `azure-devops-common`
のうち対象に合うものから `references/create.md`、`references/triage.md`、`references/review.md` または `references/start.md` を読みます。
推薦時に Review は起動しません。内部資料が未導入または除外済みならそのサービスでは
いずれも利用できません。Azure の対象確認資料などに直接依存するスキルが残る場合、
export は除外を拒みます。別の導入先やリンク先のソースから補いません。
旧名からの[切替と復旧](skill-composition.ja.md#task-triage-に移行するには)
を通常の更新より先に確認してください。

### Triage レンズ

`task-triage` は、呼び出し時に `lens=<name>` で渡すレンズで着手可能な項目を順位付けします。
`deliver`(既定)は長期的な基盤を損なわずにコア機能を優先し、`stabilize` は
重大度、ユーザー影響、リグレッション、リリースブロッカーを優先します。記録した
フェーズは更新されずに古くなるため、レンズをリポジトリのドキュメントから読むことは
しません。それ以外の `lens=` の値では順位付けせずに止まります。

レンズが変えるのは順位付けの手順だけです。分類、並列 wave と重なりの確認、
ガードレールはどのレンズでも同じです。レポートの `Current State` にはレンズと
その根拠を書きます。`deliver` ではコア機能とその出典、Deferred foundation の一覧、
`stabilize` では重大度の出典と推定した重大度です。

共有ローカルスキル `triage-common` が `references/lenses.md` でレンズの定義を
持ちます。レンズの選び方、順位付けの順序、すべてのレンズに共通の tie-breaker
(リポジトリのガイダンスとの整合、明確な受け入れ条件、適度な影響範囲、広い・
曖昧・高リスク・将来スコープの作業の後回し、トラッカーを調整項目として扱うこと)、
各レンズのルール、レポートの行です。基盤、契約、ポリシーを決める項目の順位は
レンズが決めます。各プロバイダーの照会資料は、プロバイダー上でシグナルを
どこから読むか(GitHub ではラベルとマイルストーン、Azure DevOps では Severity と
Priority フィールド)を定めます。重大度のシグナルがないときは優先度のシグナルを
重大度として扱い、どちらもないときは本文から推定して推定と明記します。

`triage-common` は `base` ではなく `github` と `azure-devops` の各 profile
に入れます。これでプロバイダー profile 単体でも triage スキルが動き
([単体で動く読み取り系スキル](#単体で動く読み取り系スキル)を参照)、profile を
組み合わせたときは重複が除かれます。レンズを追加するときは、既存のレンズと
同じ項目を持つ節を `lenses.md` に足し、そこにある有効なレンズの一覧に名前を
加えます。`setup/test/skills-wiring-profiles.test.mjs` は、どの triage スキルも
共有の順位付けルールを書き直していないことを確認します。

### Triage の詳細読み

triage スキルは、まず一覧のデータですべての open な項目を位置づけます。使うのは
一覧のフィールド、ID と状態だけに絞ったネイティブのブロック関係と親子関係、
リポジトリのガイダンスです。説明とコメントを全文読むのは detail band に入る項目
だけで、次に勧める項目、それと並行して進める項目、次の wave、band の項目に
ネイティブにブロックされている open な項目、本文次第で位置が変わる項目がそれに
当たります。詳細読みで項目の分類、重大度、コアパス上かどうかが変わったら、その項目をブロックしている項目も
位置づけ直し、概観の順に band を広げます。並行作業のグループは band の項目の
中だけで組み、それ以外の現在の wave の項目は並行作業について未確認と書きます。
レポートの `Current State` には全文を読んだ項目と一覧のデータだけで位置づけた
項目を書くので、利用者は追加の詳細読みを頼めます。

選び方は説明のテンプレートに依存しないため、項目の書き方が違うプロジェクトでも
使えます。band の外にある項目の本文にだけ書かれた依存関係や重大度は読まれず、
その項目を通じてだけ順位を変えることがあります。どこがそうかはレポートの一覧だけの
項目でわかります。このルールは `triage-common` の `references/detail-reads.md`
が持ち、各プロバイダーの照会資料は取得コマンドだけを持ちます。

### 単体で動く読み取り系スキル

各プロバイダー profile は単独で `task-triage` と `task-spec-review` を利用できます。
両者は読み取り専用です。同じ profile の `task-create` は明示確認後に項目を作成できます。いずれも push や PR 作成は行わず、`base` は必要ありません。
同じ profile に含まれる [`resolve-task-target.mjs`](#共有スクリプト) を実行するため、
`node` が必要です。ほかの共有スクリプトは使いません。明示的にオフラインで下書きする
`task-create` は、このスクリプトを実行しません。

Azure DevOps のスキルは `azure-devops-common/references/context.md` を読みます。
その target 解決は、スクリプトが出力した対象を使い、`az devops` の既定値と
矛盾すれば止まります。push remote は選びません。push remote を選ぶのは push する
スキルだけで、[`pr-publish`](../skills/local/azure-devops-common/references/pr-publish.md#resolve-the-target) にある push target rule に
従います。

`setup/test/skills-wiring-profiles.test.mjs` は各プロバイダー profile を単体で
コピーし、これらの各スキルから、すべての Markdown リンクとバッククォートで書いた
`../<skill>/...` 参照を確認します。参照先はアンカーも含めて存在しなければなりません。
スキル自身のファイルと他スキルの references はたどります。他のワークフロースキルの
`SKILL.md` は存在だけを確認し、たどりません。そのリンクはルールの置き場所を示すもので、
読み取り系スキルが読むものではないためです。

## Profile Format

Profile は JSON にします。Bash で無理に parse せず、Node で処理できるようにします。

例:

```json
{
  "description": "Office document skills",
  "external": [
    {
      "source": "anthropics/skills",
      "skills": ["docx", "pdf", "pptx", "xlsx"]
    }
  ],
  "local": []
}
```

ルール:

- `includes` は他の profile 名を持つ。
- `external[].source` は `npx skills add` に渡す `owner/repo`。
- `external[].skills` は、その source 内の skill 名。
- `local[]` は `skills/local/` 配下の名前。
- `includes` は union として展開する。
- 重複 skill は無視する。
- 循環 include はエラーにする。
- 存在しない profile、存在しない local skill、不正な external entry はエラーにする。
- 選択した local skill は実際のディレクトリでなければならない。`skills/`、`skills/local/`、`skills/local/<name>` は、リンク先がどこでも、リンク切れでも、シンボリックリンクであってはならず、skill は dotfiles のチェックアウト内に解決されなければならない。[Local Skills](#local-skills) を参照。
- domain profile は原則として独立させる。`base` が必要な場合は明示的に組み合わせるか、`workbench` のような集約 profile を使う。

## 初期 Profile

### `base`

多くのリポジトリで共通して使う provider-neutral な workflow skill.

含めるもの:

- UI 作成用の `frontend-design`
- ブラウザ自動操作用の `playwright-cli` と、ライブラリドキュメント参照用の `context7-cli`
- 公開済みの Matt Pocock Engineering / Productivity skill から選択したもの
- `repo-execution-context`、`change-review`、`change-adversarial-review`、`change-security-review`、runtime isolation の local skill
- worker の草稿とコーディネーターの質問の流れ、commit 済み snapshot のローカルレビュー手順、リスク tier、delivery の完了ポリシーを共有する `delivery-common`
- design preflight の前に、before/after の具体例を含む概要で issue や Work Item の内容を読み上げ、決めていることと決めていない点をユーザーと合意する `shared-understanding`
- 明示呼び出し専用（Codex は `$worktree-build-warmup`、Claude Code は `/worktree-build-warmup`）の `worktree-build-warmup`。プロジェクトごとに一度だけ設定し、新しい worktree が main worktree のビルド成果物をコピーするか、並行利用できるビルドキャッシュを共有するようにします。start 系 skill はプロジェクトに記載された worktree セットアップとして warmup を実行し、どのツールチェーンを計測済みかは recipe に記録されます
- Lauren Tan の pstack を元にした29個の local skill（[Adapted from pstack](#adapted-from-pstack) を参照）
- `git-commit`

Matt Pocock の `misc`、`personal`、`in-progress`、`deprecated` skill は含めません。
Superpowers は `base` に含めません。`writing-great-skills` は上流で改名されたため、後継の `writing-for-agents` を使います。

以前の GitHub 対応込みの baseline が必要な場合は `base,github` を使います.

#### Adapted from pstack

`base` には、Lauren Tan の pstack をこの環境の作業範囲と承認ルールに合わせた29個の
local skill が含まれます。外部パッケージ、プラグインの hook、モデル設定、既定の
自動ルーティングは追加しません。既存の `tdd`・`teach` は維持します。

これらは独立した `pstack` profile でしたが、`base` の delivery が `architect` と
`arena` を任意 workflow として実行するため、
[#271](https://github.com/daisukekobayashi/dotfiles/issues/271) で `base` に移しました。
これは [ADR 0001](adr/0001-pstack-principles-in-delivery.ja.md) が検討して退けた
「`how`・`why`・`prove-it-works`（現 `principle-prove-it-works`）を `base` に移す」案を置き換えるものです。
`pstack` profile はもうなく、`--profile ...,pstack` は未知の profile として失敗します。

| Skill | 責務 |
|---|---|
| `how` | 現在の実行経路・データフロー・責任の所在を読み取り専用で説明する。 |
| `why` | Git・PR・Issue・ADRから設計理由を調べ、記録と推測を区別する。読み取り専用。 |
| `architect` | 呼び出し側の使い方と契約を設計する。実装への移行は元の依頼範囲に従う。 |
| `arena` | 共通基準で独立した候補を比較する。書き込み先を分離し、統合結果を検証する。 |
| `interrogate` | 独立したレビューを読み取り専用で行い、根拠に基づいて統合する。 |
| `blast-radius` | 明示起動または High tier の delivery で、安全性を支える前提を隔離した実験で確かめる。 |
| `create-verification-skill` | プロジェクト固有の検証手順と feature map を作り、その手順を実行確認する。 |
| `maintain-verification-skill` | 既存の検証手順をソースと実動作に照合して保守し、製品の契約を保つ。 |
| `create-formal-verification-skill` | テストが届きにくい性質を1つ形式検証し、それを再確認するプロジェクト固有の skill を残す。 |
| `maintain-formal-verification-skill` | プロジェクトの形式検証をコードに合わせ直し、検証のずれとコードのバグを区別する。 |
| `statechart` | TLA+ モデルを TLC で検査するか Lean 4 の証明を読み、結果を平易な Mermaid 図で説明する。 |
| `verification-audit` | リポジトリの検証を一度だけ監査する。普段の入口が何を実行するかと、手で保たれている規則を調べ、履歴が裏付けるギャップを最大1つ、実証したゲートで閉じる。 |
| `evaluate-skill` | 両エージェントで、スキルの候補実行・条件名を伏せた採点・結果の整理を進める。 |
| `benchmark-checklist` | 明示起動で、性能測定値の律速要因・チューニング・限界・エラー・再現性・影響度・処理の実行有無を確かめる。 |
| `principles` | pstack の24原則の索引。原則ごとに、いつ適用するかと、leaf・既存の skill やルールが担う・不採用・根拠待ちのどれかを示す。 |
| `principle-prove-it-works` | leaf: 完了の主張と観測した挙動を対応させる。 |
| `principle-encode-lessons-in-structure` | leaf: 根拠のある再発パターンを、型・テスト・既存の検査などで防ぐ。 |
| `principle-explain-the-number` | leaf: 測定値を信頼する前に、律速要因と他に測っている可能性のあるものを確かめる。 |
| `principle-attack-the-premise` | leaf: 失敗した修正に共通する前提を書き出し、検証する。 |
| `principle-subtract-before-you-add` | leaf: 足す前に複雑さを取り除く。 |
| `principle-laziness-protocol` | leaf: 判断を一か所にまとめ、差分を最小にする。 |
| `principle-fix-root-causes` | leaf: 症状が出た場所ではなく、最初の誤りを直す。 |
| `principle-redesign-from-first-principles` | leaf: 新しい要件を、最初からの前提だったように設計に組み込む。 |
| `principle-minimize-reader-load` | leaf: 読み手が追う層と可変の状態を減らす。 |
| `principle-model-the-domain` | leaf: ドメインの状態と規則を、散らばった分岐ではなくデータ構造で表す。 |
| `principle-boundary-discipline` | leaf: システムの境界で検証し、検証済みのデータを内側に渡す。 |
| `principle-type-system-discipline` | leaf: 不正な状態・取り違えた値・扱い漏れの variant を型で拒む。 |
| `principle-make-operations-idempotent` | leaf: 再試行や再開した操作が、途中の失敗や再実行の後も同じ状態に収束するようにする。 |
| `principle-experience-first` | leaf: 合意した成果と範囲の中で、成果物を使う人への影響で設計を選ぶ。 |
| `principle-build-the-lever` | leaf: 作業を行うか確かめる、小さな再実行可能なツールを作る。 |

[#338](https://github.com/daisukekobayashi/dotfiles/issues/338) で加えた7つの leaf は
次の代表的なユースケースで採用し、それぞれ既存の skill やルールと次のように重なります。

- `principle-minimize-reader-load`: 値が1か所からしか呼ばれないラッパーと共有の
  可変フィールドを通って流れるモジュールのレビュー。`codebase-design` の deletion
  test は素通しのモジュールを除き、leaf は可変の状態の範囲を狭めることを加えます。
- `principle-model-the-domain`: 機能が増えるたびにフェーズの確認と対になる真偽値が
  増えるワークフロー。`domain-modeling` は用語集と ADR を、`architect` は自身が
  設計する変更のドメインの状態を担い、leaf はあらゆるコードで状態をデータ構造に
  表します。
- `principle-boundary-discipline`: 内部の関数が同じフィールドを何度も確かめる CLI や
  設定ローダー。`principle-type-system-discipline` は同じ境界で外部データをパースし、
  この leaf は検査の置き場所を決め、内側のロジックを純粋に保ちます。
- `principle-type-system-discipline`: 2つの ID 文字列や単位を取り違えやすい
  TypeScript や Rust の API。`principle-model-the-domain` が構造を選び、この leaf は
  型にそれを守らせます。
- `principle-make-operations-idempotent`: クラッシュ後に再実行する setup や移行の
  コマンド。このリポジトリの `setup.sh skills` の再実行もその例です。delivery の
  resume のルールは delivery 自身の手順を収束させ、leaf は agent が設計するコマンドや
  ループを導きます。
- `principle-experience-first`: 合意した機能の中での CLI のエラー出力やライブラリの
  呼び出し形の選択。製品の方向や機能の範囲を変えるトレードオフは、
  `shared-understanding` が尋ねるユーザーの意図のままです。
- `principle-build-the-lever`: 多数のファイルにわたる繰り返しの編集や確認を小さな
  スクリプトで行い、再実行して確かめること。ツールをリポジトリに残すかは、
  グローバルルールの Scope and Conduct と承認の段階が決めます。

呼び出し例は `$how この処理の経路を説明して`、`$why この状態を永続化した理由は？`、
`$architect このインターフェースを設計して`、`$arena この案を比較して`、
`$interrogate この変更をレビューして`、`$blast-radius このスキーマ変更を検証して`、
`$create-verification-skill このCLIの検証手順を作って`、
`$maintain-verification-skill このアプリの検証手順を更新して`、
`$evaluate-skill maintain-verification-skill`、
`$benchmark-checklist この高速化を検証して`。
Claude Code では、その環境の skill 呼び出し方法を使います。
エージェントは原則に `principles` 索引から届きます。索引は description で、または
原則が名前で言及されたときに参照され、
15の `principle-*` leaf は上流と同じく明示起動のみで、索引から読むか、各 workflow
skill がリンクで読みます。索引と leaf の採用理由は
[ADR 0004](adr/0004-adopt-pstack-principles-through-an-index.ja.md) に記録しています。
`principle-prove-it-works`・`principle-encode-lessons-in-structure`・
`principle-explain-the-number` は #318 より前は `prove-it-works`・
`encode-lessons-in-structure`・`explain-the-number` という名前でした。
インストール済みのリンクを新しい名前に合わせるため、skills の setup を再実行してください。
#338 で加えた7つの leaf を入れるためにも再実行します。それまでは、索引からそれらへの
リンクは解決しません。
#318 より前の snapshot と `evaluate-skill` で比べるときは、両方の実行で同じ suite を使い、
旧版の実行で supporting skill の旧名を指定します。
[リビジョンの比較手順](../skills/local/evaluate-skill/references/execution.md#define-the-comparison)を参照してください。

delivery でのこれらの skill の使い方は
[ADR 0001](adr/0001-pstack-principles-in-delivery.ja.md) で決めています。
delivery は `delivery-common` の
[Optional Workflows](../skills/local/delivery-common/references/optional-workflows.md)
の registry に登録されたこれらの workflow だけを実行します。design preflight の
草案では、interface・data shape・module boundary の one-way door に関する質問に
`architect` を実行し、High tier ではそのうえで2案が残る質問に、`architect` とは
別の registry entry として `arena` を実行します。`arena` の候補は設計スケッチです。
delegation がない場合は、coordinator が `architect` を設計のみで自ら実行し、
`arena` は実行しません。未インストールの場合や trigger・tier の条件を
満たさない場合は not run として報告します。shared understanding と preflight の
草案では、現状の挙動や経緯についての主張ごとに `how` または `why` の方法を
明記します。これらの skill 自体は実行しません。

Local Review では Medium・High tier の変更済みの指示を、レビュー対象の worker head
で `evaluate-skill` によるスモーク実行にかけます。検証記録と判断サマリーには、
実行状況とエージェントが実際に試せた範囲を記載します。
[delivery のスモーク実行](skill-evaluation.ja.md#delivery-のスモーク実行)を参照してください。
High tier の Local Review では、利用できる場合に
[blast-radius](../skills/local/delivery-common/references/local-review.md#blast-radius) も実行します。
固定した worker head で adversarial review の隔離と証拠のルールを使います。
コーディネーターは確認した証拠に基づいて指摘を評価し、判断サマリーに任意実行の状況を記載します。
delivery 自身の出力が、時間やトークン消費量の比較など、高速化や性能低下の数値を主張する場合は、
[Performance Claims](../skills/local/delivery-common/SKILL.md#performance-claims)
に従い、その数値の実行回数・ばらつき・律速要因を示すか、未確認の項目を明記して
inconclusive と表示します。worker 自身の実装・修正の報告が数値を主張する場合は、tier に
関係なく、その worker が報告前に、自分の task worktree で自分の計測に対して
`benchmark-checklist` を full モードで30分以内に実行します
（[Project verification](../skills/local/delivery-common/references/worker-dialogue.md#project-verification)）。
未インストール・利用不可・オプトアウトの場合は not run として報告します。別の
checkout が必要な変更前の計測など、そこで実行できないものは未確認の項目として明記します。
PR 本文など別の場所で初めて書かれた主張にはルールだけを適用し、コーディネーターが
マージ確認または最終報告の時点で、公開した head の検証記録と PR の主張を照合します。
数値の主張がない delivery では checklist を実行しません。
delivery は、`principles` 索引の抑制側の原則を、それが当てはまる手順で名指しし、
索引がインストールされていなくても成り立つ短い本文のルールを添えます。Local Review の
[Assess findings](../skills/local/delivery-common/references/local-review.md#assess-findings)
は、同じ種類の指摘が local または hosted のラウンドをまたいで再発したときに
`principle-attack-the-premise` を適用します。shared understanding と design preflight の推奨は、
取り除く案と小さい案を先に検討します。実装とすべての修正は
[Restraint in Implementation and Fixes](../skills/local/delivery-common/SKILL.md#restraint-in-implementation-and-fixes)
に従います。
ADR 0001 の残りは子 issue で管理しています。

`arena`・`interrogate`・`blast-radius`・`create-verification-skill`・
`maintain-verification-skill`・`evaluate-skill`・`benchmark-checklist` は
指定された delivery のステップ以外では、ユーザーによる明示起動に限定します。
Codex は `policy.allow_implicit_invocation: false` を維持します。
Claude Code では、`arena`・`blast-radius`・`evaluate-skill`・`benchmark-checklist` から
`disable-model-invocation` を外し、ユーザーが明示依頼した `task-delivery` の対象ステップ、またはそれらを手順に挙げた `agent-workflow` のワークフローで起動できるようにします。
description と本文冒頭の条件で対象を限定します。他の skill には
`disable-model-invocation: true` を設定します。
Codex では `$skill-name`、Claude Code では `/skill-name` で呼び出します。
他の skill からの参照だけでは起動しません。`architect` は、ユーザーが
`arena` を明示起動した場合を除き、自身で設計案を比較します。

`how`・`why`・`architect`・`principles` はタスクの description に従って選択できます。
登録されている全 skill を毎回実行する構成ではありません。
候補・レビューの並列実行は条件と上限を設け、利用できない場合は独立性の限界を明示します。

`architect` は利用可能な `codebase-design` の設計語彙を参照し、明示依頼された
事前確認は `design-preflight` に任せます。`interrogate` は利用可能な
`change-review`・`change-adversarial-review` の観点を参照しますが、明示起動限定の
workflow 自体は呼び出しません。それらを使えない場合に備えて最小限の代替基準を持ちます。
読み取り専用の調査・レビュー、実験による検証、修正の責務を分けます。
commit・push・依存関係・外部書き込み・破壊的操作の承認は、ユーザーの指示に従います。

live なリンクの正本にする checkout へソースを反映してから実行します。

```sh
./setup.sh skills profile validate --profile base,github
SETUP_DRY_RUN=1 ./setup.sh skills --scope user --profile base,github
./setup.sh skills --scope user --profile base,github
```

User scope は共通 view を作り直すため、維持したい profile をすべて指定します。
これらは local skill ですが、`base` は自身の外部 skill のために外部の skills CLI を
実行する場合があります。実行計画と必要な承認を確認してください。
後で削除する一時 worktree から live な user link を作らないようにします。
Project scope では `--scope project --profile base` を使えます。

共通の生成手順は user scope に置き、生成した検証コマンド・feature map・再利用する
helper は対象プロジェクトの skill ディレクトリに置きます。生成した手順は実行確認まで
draft とし、検証済み範囲は実際に通した経路に限定します。実行ごとの証拠は ignore された
一時領域に保存し、プロセス終了後も残します。

`maintain-verification-skill` はCodexとClaude Codeで同じ本文を使います。
未検証の機能が残る場合は blocked とし、製品本体の修正は範囲に含めません。
明示起動する [evaluate-skill](skill-evaluation.ja.md) が候補の実行・採点・結果の整理を進め、
準備用の補助スクリプトもスキル内に同梱します。両エージェントで共通の課題と
判定基準を使い、環境の準備や設定検証だけで実モデルでの成功とはしません。

`arena`・`interrogate`・`benchmark-checklist`・
`principles`・`principle-explain-the-number`、索引と一緒に加えた5つの leaf、#338 で加えた7つの leaf は上流リビジョン
[`0b46ec399d55f2829e88822998f53b84944837d3`](https://github.com/cursor/plugins/tree/0b46ec399d55f2829e88822998f53b84944837d3/pstack) に追従しています。
最初の9スキルのうち残り6つは
[`12d587dfb20741cafc376c42c696c5f6e2a64487`](https://github.com/cursor/plugins/tree/12d587dfb20741cafc376c42c696c5f6e2a64487/pstack) を参照し、
`0b46ec3` までの上流の変更は照合したうえで取り込んでいません。
`create-verification-skill`（feature map の実例を含む）、`create-formal-verification-skill`、
`maintain-formal-verification-skill`、`statechart` は上流リビジョン
[`e8c120c934bfba4e95da2644a9fa573181c92bff`](https://github.com/cursor/plugins/tree/e8c120c934bfba4e95da2644a9fa573181c92bff/pstack) に追従しています。
各 skill に出典リンク・ローカルでの調整理由・Lauren Tan の MIT license を含めます。

`principle-prove-it-works` は、検証の計画が競合・不変条件・テストの届きにくいケースに
関わり、プロジェクトに形式検証スキルがないとき、
[ADR 0006](adr/0006-classify-upstream-pstack-workflow-skills.ja.md) のとおり
`create-formal-verification-skill` を一度だけ提案します。提案するのはユーザーと直接話す
エージェントだけです。delivery の worker やレビュアーのように別のエージェントのために
働くエージェントは、提案を follow-up 候補として報告します。これにより delivery は既存の
follow-up の扱いを保ち、delivery のルールはこの leaf を名指ししません。leaf は
`create-formal-verification-skill` にリンクするので、leaf を含む export は提案先の
skill も含みます。`create-formal-verification-skill` は `statechart` をリンクせずに名前で
指します。`statechart` が未インストールでも指示は成り立ち、ダウンロードと実行を行う
`statechart` のスクリプトは、選んだ export にだけ入ります。`statechart` は上流の実行用
スクリプトを移植し、上流が所有する `scripts/test/` と fixture は移植しません。この
リポジトリでは `statechart` のテストを実行しません。生成される検証スキルと形式検証
スキルは、[project skill storage](../skills/local/create-verification-skill/references/project-skill-storage.md)
の保存規則を共有します。生成される形式検証スキルはプロジェクトの言葉で対象領域を
名前にし、`verify-` 接頭辞は使いません。この接頭辞は `maintain-verification-skill` が
走査し、delivery の `verify-<app>` が選ぶ対象だからです。形式検証の skill と提案は、
生成された skill を名前ではなく実行する内容で見分けます。
保守・評価スキルは自身の本文に参照した上流リビジョンを記載します。
`evaluate-skill` は上流の Eval playbook を独立したローカルスキルにしたもので、
上流に同名の独立スキルがあるという意味ではありません。
leaf は上流の `principle-` 付きの名前を保ちます。`principles` は上流 `poteto-mode` の
Principles 節を元にしています。索引と一緒に加えた leaf と #338 で加えた leaf は上流の本文を保ち、
ローカルの規則が優先する箇所を `Source` 節に列挙します。
`principle-experience-first` と `principle-build-the-lever` は ADR 0004 に記録した範囲に
`description` だけを書き換え、`principle-type-system-discipline` はどのローカル profile も
インストールしない skill への案内を外します。
`principle-explain-the-number` は `benchmark-checklist` をユーザーが起動する workflow として
示すだけで、自身では実行しません。自動同期するプラグイン fork ではなく、
上流の変更とローカルの契約を照合して更新する構成です。

##### Upstream workflow skill classification

上流リビジョン
[`e8c120c934bfba4e95da2644a9fa573181c92bff`](https://github.com/cursor/plugins/tree/e8c120c934bfba4e95da2644a9fa573181c92bff/pstack)
の `pstack/skills/` 配下のすべての skill に、
[ADR 0006](adr/0006-classify-upstream-pstack-workflow-skills.ja.md) で決めた区分を
1つずつ与えます。区分は adopted、covered（対象が取りこぼすものを併記）、
not adopted、deferred（昇格させる根拠を併記）です。採用済みの skill は上に挙げた
出典リビジョンを保ちます。後の照合では、この固定と行をまとめて更新します。

| 上流 skill | 区分 | 理由または対象 |
|---|---|---|
| `principle-*`（24） | ADR 0004 で分類済み | 行は `principles` 索引にあります。[ADR 0004](adr/0004-adopt-pstack-principles-through-an-index.ja.md) を参照。 |
| `architect` | Adopted | [`architect`](../skills/local/architect/SKILL.md#source)。ホストの探索、preflight と `arena` の明示的な起動、設計だけの依頼にはスケッチを返すこと。 |
| `arena` | Adopted | [`arena`](../skills/local/arena/SKILL.md#source)。High tier の delivery preflight を含む明示起動と、許可されたモデルでの上限付きの fan-out、候補ごとの隔離。 |
| `automate-me` | Not adopted | 個人用の `-mode` skill を作るもの。ローカルの作業上の好みは `ai-rules` とユーザーの指示ファイルにあります。 |
| `benchmark-checklist` | Adopted | [`benchmark-checklist`](../skills/local/benchmark-checklist/SKILL.md#source)。明示起動と delivery の1手順。信頼できるコードの既存の計測だけを実行し、未確認のコード、インストール、チューニングの前に確認します。 |
| `blast-radius` | Adopted | [`blast-radius`](../skills/local/blast-radius/SKILL.md#source)。隔離した probe での明示起動。修正は呼び出し元に任せ、上流の自動の arena と編集の工程を省きます。 |
| `bro` | Not adopted | メッセージを平易な言葉で言い直すのに skill は要りません。 |
| `correct` | Deferred | `principle-encode-lessons-in-structure` と [#392](https://github.com/daisukekobayashi/dotfiles/issues/392) の経路が、繰り返す誤りをチェックに変えます。[#404](https://github.com/daisukekobayashi/dotfiles/issues/404) か後の監査が、それらでチェックにならなかった繰り返しの誤りを記録したら昇格します。 |
| `create-formal-verification-skill` | Adopted | [`create-formal-verification-skill`](../skills/local/create-formal-verification-skill/SKILL.md#source)。明示起動、`verify-` 接頭辞を使わない共有の保存規則、リンクせず名前で指す `statechart`、既存の承認の下でのツールのダウンロード、使い捨ての worktree かコピーでの一時的な破壊。提案は `principle-prove-it-works` が担います。 |
| `create-verification-skill` | Adopted | [`create-verification-skill`](../skills/local/create-verification-skill/SKILL.md#source)。明示起動、プロジェクトが所有する出力先、ユーザーのファイルの保護、範囲を限った証拠の保存。feature map の実例は証拠を明示した保存先に置きます。 |
| `figure-it-out` | Covered | `task-delivery` と `design-preflight`。Issue の外の作業向けの、判断を記録する playbook は取りこぼします。 |
| `how` | Adopted | [`how`](../skills/local/how/SKILL.md#source)。狭い質問は直接調べること、Cursor のモデル振り分けを使わない上限付きの委任、読み取り専用の範囲。 |
| `in-your-own-words` | Covered | `shared-understanding` による、既存の書かれた依頼、Issue、Work Item の一文での読み返し。書かれた依頼がなく会話だけから目標を言い直すことは取りこぼします。 |
| `interrogate` | Adopted | [`interrogate`](../skills/local/interrogate/SKILL.md#source)。明示起動と読み取り専用のレビュー。実行による証明は delivery の `change-adversarial-review` が担います。 |
| `ketchup` | Not adopted | 会話の要約。delivery の decision summary が、ユーザーの判断待ちの項目をすでに挙げます。 |
| `ketchup-video` | Not adopted | どの profile もインストールしない動画の描画ツールが必要です。 |
| `maintain-formal-verification-skill` | Adopted | [`maintain-formal-verification-skill`](../skills/local/maintain-formal-verification-skill/SKILL.md#source)。明示起動、共有の保存規則、更新した検査がまだ失敗しうることを示す破壊は使い捨ての worktree かコピーで行い、ダウンロード・commit・公開は既存の承認に従います。 |
| `maintain-verification-skill` | Adopted | [`maintain-verification-skill`](../skills/local/maintain-verification-skill/SKILL.md#source)。明示起動とプロジェクトによる所有。古い feature ファイルは生成側の4つの見出しへ移します。自動の PR 公開の代わりにローカルの結果を返します。 |
| `make-bot-ui` | Not adopted | Grok Bot の webhook と Tailscale 向けの UI を作るもので、適用する対象がありません。 |
| `no-comments` | Not adopted | レビューの後にアプリケーションのコードを編集します（不要な経路の削除、引数の削除、根本原因の修正の実装）。ローカルのレビューは読み取り専用で修正を呼び出し元に任せ、範囲は `change-review` と `REVIEW.md` が決めます。 |
| `no-prose` | Deferred | [#404](https://github.com/daisukekobayashi/dotfiles/issues/404) の監査の試行と重なります。監査の問いが見逃す、強制できる文章のルールを監査が記録したら昇格します。 |
| `poteto-help` | Not adopted | pstack の設定と skill 選びの案内で、この文書がその役割を担います。形式検証の案内は #409 で `principle-prove-it-works` に移ります。 |
| `poteto-mode` | Covered | Principles 節は `principles` 索引です。応答のスタイルと明示的なモードは取りこぼします。 |
| `recall` | Covered | `handoff` と delivery の再開用の記録。会話履歴から文脈を組み立て直すことは取りこぼします。 |
| `reflect` | Deferred | `principle-encode-lessons-in-structure` は訂正が繰り返されたときだけ働き、セッションで初めて得た永続的な教訓を既存の skill の修正に回すローカルの workflow はありません。そうした教訓が失われて誤りが再発したら昇格します。 |
| `reframe` | Deferred | 対応するローカルのものはありません。曖昧な説明が `find-unknowns` や `shared-understanding` を止め、専門用語があれば決着していた場合に昇格します。 |
| `setup-pstack` | Not adopted | Cursor のモデルの役割を設定するもの。ローカルの delivery はモデルをユーザーの依頼から受け取ります。形式検証の提案は #409 に移ります。 |
| `sharpen` | Covered | `find-unknowns` と `grilling`。プロンプトの書き直しは取りこぼします。 |
| `show-me-your-work` | Covered | delivery の進捗記録とレポート。delivery の外の自律作業の判断記録は取りこぼします。 |
| `statechart` | Adopted | [`statechart`](../skills/local/statechart/SKILL.md#source)。明示起動。最初の TLA+ 実行では mise を通じて TLC と Java をダウンロードし、Lean と Pele のインストールも含めて既存の承認の段階のもとで行います。上流の `scripts/test/` と fixture は移植しません。 |
| `swarm` | Deferred | `arena` と `interrogate` は、それぞれの作業のために上限付きの並列 worker を動かします。それらに合わない汎用の fan-out（範囲の分割や競争など）が必要な作業が出たら昇格します。 |
| `tdd` | Covered | `base` に入る `mattpocock/skills` の `tdd` がテスト先行の作業を扱います。TDD を省く場合の上流の規則と、失敗するテストを書けないときの代替手順は取りこぼします。 |
| `teach` | Covered | `base` に入る `mattpocock/skills` の `teach` と、`how`・`why`・`learning-partner`。インストールされる `teach` は学習用の作業場を始めるもので、`how` と `why` をまとめた1つの説明は取りこぼします。 |
| `technical-writing` | Deferred | エージェント向けの文章は `writing-for-agents` が扱います。その基準なら防げた文書の欠陥が記録されたら昇格します。 |
| `typescript-best-practices` | Deferred | TypeScript 固有のもの。利用側の TypeScript リポジトリで、これなら防げたレビュー指摘が記録されたら昇格します。 |
| `unslop` | Deferred | エージェント向けの文章は `writing-for-agents` が扱います。これなら防げた文章の欠陥が記録されたら昇格します。 |
| `why` | Adopted | [`why`](../skills/local/why/SKILL.md#source)。特定のサービスに依存しない Git、PR、Issue、ADR の調査と、厳格な読み取り専用の境界。 |

### `github`

GitHub workflow skill:

- `skills/local/` 配下の自作 GitHub issue, pull request, AI review, merge cleanup skill
- `task-delivery`、`agent-workflow`、`worktree-cleanup`、`pr-publish`、`pr-create`、`pr-review`、`task-create`、`task-spec-review`、`task-triage`、`task-start` と各入口で使う GitHub の資料 `github-common`
- [Triage レンズ](#triage-レンズ) 用の `triage-common`

Azure DevOps provider profile では, GitHub の `issue` skill に相当するものを `work-item` skill として扱います.

### `workbench`

広めのリポジトリ作業向けの標準 workbench profile。

含めるもの:

- `base`
- `docs`
- `browser`

### `office`

Office/document 系:

- `docx`
- `pdf`
- `pptx`
- `xlsx`

### `azure`

現在の curated set から選ぶ Azure cloud/resource management 関連:

- `azure-*`
- `appinsights-instrumentation`

利用価値がある Azure skill だけを明示的に入れ, 利用可能な Azure skill を機械的に全部入れないようにします.

`azure-rbac` は配布元のスキル実体を確認できないため含めません。

### `azure-devops`

Azure DevOps workflow skill:

- `azure-devops-cli`
- `azure-devops-common`
- `task-create`
- `task-spec-review`
- `task-triage`
- `triage-common`
- `task-start`
- `task-delivery`
- `agent-workflow`
- `pr-create`
- `pr-publish`
- `pr-review`
- `worktree-cleanup`

`task-start` は独立した worktree を準備し、実装まで進めます。
`pr-create` は PR の作成・再利用を担当し、
`pr-publish` は検証・commit・push の後に PR 作成を委譲します。
`worktree-cleanup` は完了した作業のローカル branch と worktree を削除します。
リモートの source branch の先頭が完了済み PR のマージ元と一致する場合は、その削除も提案します。

`task-delivery` は Azure DevOps Services の Azure Boards と
Azure Repos Git を対象に、独立 worktree、`shared-understanding`、
`design-preflight-with-docs`、実装、
2種類のローカルレビュー、PR 公開、承認後のマージ、承認後のローカル cleanup
までをまとめます。Claude Code では `/task-delivery Azure DevOps Work Items 123 456`、
Codex では `$task-delivery Azure DevOps Work Items 123 456` のように Work Item ID を
指定します。前提スキルは `base,azure-devops` で揃えます。
GitHub 版と Azure 版は、worker が草稿を作りコーディネーターがユーザーに質問する
`delivery-common` の流れ、ローカルレビュー手順、完了ポリシー、ホスト別の reviewer を共有します。一括フローの明示依頼は preflight、adversarial review、
PR 公開への委譲を含み、既存の承認条件に従います。マージと cleanup はそれぞれ
対象を示して確認します。Work Item の状態遷移には明示的な意図が必要で、
マージ後の実状態も確認します。再開記録は一時的な agent-work 領域に残します。
公開には `pr-publish` を使い、公開後の AI レビュー依頼・対応
サイクルは実行しません。必須 policy、CI、人間の承認はマージ前に確認します。

Work Item のリンクと状態遷移のルールは
[共通文書](../skills/local/azure-devops-common/references/context.md#work-item-links-and-state-transitions)
に集約します。PR 作成スキルがルールを適用し、公開スキルは Work Item の文脈を渡します。

`azure-devops` は `azure` から独立しています. Azure DevOps リポジトリでは `base,azure-devops` を使います. 同じリポジトリで Azure cloud/resource 作業も必要な場合だけ `base,azure,azure-devops` を使います.

Azure DevOps の AI review request/follow-up skill は, 初期対応では意図的に含めません.

GitHub と Azure DevOps の workflow 対応:

| GitHub skill | Azure DevOps skill |
|---|---|
| `task-create` | `task-create` |
| `task-spec-review` | `task-spec-review` |
| `task-triage` | `task-triage` |
| `task-start` | `task-start` |
| `task-delivery` | `task-delivery` |
| `agent-workflow` | `agent-workflow` |
| `pr-create` | `pr-create` |
| `pr-publish` | `pr-publish` |
| `pr-review` | `pr-review` |
| `worktree-cleanup` | `worktree-cleanup` |

### `frontend`

Frontend、UI、React、Tailwind、SEO、Remotion、web design 系。

`frontend-design` は `base` にも含めます。`frontend` 単独でも使えるようにここにも残し、`base,frontend` を組み合わせた場合は重複を除きます。

Browser automation は frontend 開発以外でも使うため、ここにはデフォルトでは含めません。

### `browser`

Browser automation/debugging 系:

- `agent-browser`
- `browser-use`
- `chrome-devtools`

`playwright-cli` は `base` に含めます。これらのツールと併用する場合は `base,browser` を指定します。

### `data`

Data/database 系:

- `redis-core`
- `supabase-postgres-best-practices`

### `docs`

執筆とドキュメント作成を支援する skill:

- `writing-partner`

ライブラリドキュメント参照用の `context7-cli` は `base` に含めます。

## CLI Behavior

Profile ベースの skills setup は TypeScript を正本にします。bootstrap 時に TypeScript runtime を要求しないよう、生成済みの Node runtime を commit します。

Runtime entry point:

```text
setup/skills.js
```

TypeScript source:

```text
setup/src/skills.ts
```

Bash と PowerShell の責務:

- setup path と環境変数の解決
- `node setup/skills.js` の起動

Node runtime の責務:

- skills flag の parse
- profile JSON の読み込みと validation
- `includes` の展開
- source ごとの external skill merge
- local skill 名の validation
- local と external、または external source 同士の skill 名衝突の拒否
- 外部 skill 用の `npx skills add` 実行
- local skill の link 作成
- project output の backup と rollback
- `.agents/skills-profile.json` の出力
- user scope の最終 link 作成

Profile add/remove の補助コマンドは初期実装の対象外にします。Profile JSON は手で編集し, `./setup.sh skills profile validate` で検証します。

## Export

`skills export` は、選択した skill と agent ルールを自己完結したバンドルとしてディレクトリに書き出します。dotfiles リポジトリ全体や個人設定を渡さずに skill 環境を共有するためのコマンドです。

脅威モデル: export を実行する人と dotfiles のチェックアウトは信頼します。Export が防ぐのは、操作ミス (誤った `--out`、`--force` の誤用、リンクが壊れたバンドル) と、個人情報がバンドルに入って外に出ることです。Export の実行中に他のローカルユーザーがファイルを変更する場合は対象外です。

```sh
./setup.sh skills export --profile base,github --out ~/share/ai-skills
./setup.sh skills export --profile base --agent codex --exclude teach --out ~/share/ai-skills --force
```

```powershell
.\setup.ps1 skills export --profile 'base,github' --out $HOME\share\ai-skills
```

- `--profile <csv>` と `--out <dir>` は必須です。Profile はインストールと同じく、`setup/src/skill-profiles.ts` の共通 resolver で解決します。同じ profile を 2 回指定しても 1 回として扱います。
- `--agent` はインストールと同じ `codex` と `claude-code` を受け付けます。繰り返し指定とカンマ区切りが使え、省略時は両方です。
- `--exclude <csv>` は local skill と外部 skill のどちらも除外できます。含まれる skill が依存する skill を除外すると `<dependency> is required by <skill>` で失敗します。Profile が含まない skill を指定しても失敗します。
- `--force` は以前のバンドルだけを置き換えます (後述)。
- 値を取るオプション (`--profile`、`--agent`、`--exclude`、`--out`) の直後に別の `--` オプションが来た場合は、値がないものとして失敗します。`--` で始まるパスは `./--name` のように書きます。
- `--scope` と `--copy` (PowerShell では `-Copy`) は export では使えません。
- `SETUP_DRY_RUN=1` では選択結果を表示するだけで、何も書き出しません。
- 出力ディレクトリは dotfiles リポジトリの外にある必要があります。Export は `--out` をファイルシステムと同じ方法で解決します。存在する最も長い先頭部分を書かれたとおりに OS に解決させ (`..` より先にリンクをたどります)、パスの構文はプラットフォームのものに従うので、Linux と macOS ではバックスラッシュは名前の一部です。ディレクトリはファイルシステム上の同一性で比較します。そのため、大文字小文字を区別しないボリューム上で大文字小文字だけが異なる表記など、チェックアウトの別の書き方も拒否します。まだ存在しないディレクトリの後の `..`、ファイルの下に続くパス、Windows での `C:bundle` のようなドライブ相対パスは失敗します。
- PowerShell ではカンマ区切りの値を `'base,github'` のように引用符で囲みます。囲まないと PowerShell が配列として渡すためです。`setup.ps1` は export の引数をそのまま Node に渡すので、`--out` が PowerShell の共通パラメーターと解釈されることはありません。

### バンドルの構成

```text
<out>/
  skills/<name>/       # local skill の実ファイルコピー
  AGENTS.md            # Codex 用ルール (codex 選択時)
  CLAUDE.md            # Claude Code 用ルール (claude-code 選択時)
  README.md            # 各部分の配置先と外部 skill のインストールコマンド
  skills-bundle.json   # マニフェスト
```

バンドルは `skills/local/<name>/`、`skills/profiles/`、`ai-rules/` だけから作ります。`claude/settings.json`、`codex/config.toml`、`codex/profiles/`、MCP 設定、その他のファイルは含めません。

選択した skill も依存として追加した skill も、ルートに名前がちょうど `SKILL.md` の通常のファイルを持つ必要があります。skill 内のファイル名はすべて正しい UTF-8 でなければなりません。選択した local skill は `scripts/` や `references/` を含むディレクトリ全体を、実行ビットを保ったままコピーします。最上位の `evals/` はこのリポジトリ用の開発フィクスチャなのでコピーしません。選択した skill の中にシンボリックリンクがある場合や、選択した skill のディレクトリ自体がシンボリックリンクの場合、export は失敗します。

読み取りはすべて dotfiles のチェックアウト内に限ります。Export は中身を読む前に、`ai-rules/`、`skills/local/`、`skills/profiles/`、選択した各 skill ディレクトリ、各 profile ファイル (`includes` で読むものを含む)、各ルールファイルが、シンボリックリンクではない実際のディレクトリまたはファイルで、チェックアウト内に解決されることを確認します。パースに失敗した profile は名前と位置だけを報告し、内容は表示しません。Profile 名、`includes` の各要素、local skill 名はそれぞれ 1 つのパス要素 (`[A-Za-z0-9][A-Za-z0-9._-]*`) でなければならず、`skills/local/` と選択した各 skill ディレクトリはシンボリックリンクであってはなりません。この 2 つの制約はインストールと検証でも同じです。

バンドルを単体で使う場合は、`AGENTS.md` または `CLAUDE.md` を別途統合します。
`skills/` だけをコピーすると、明示指定されたスキルが使えない場合の停止ルールが届きません。

**単体バンドルでの共通タスクスキルの更新**。上書きコピーでは旧入口が残り、
利用できないスキルを明示した場合の停止ルールが働きません。

1. 対象ホストの利用を止め、名前付き環境を含むユーザーとプロジェクトの一覧を確認します。
   旧バンドル、マニフェスト、導入記録で所有元と内容を照合し、宣言名、実体のパス、
   リンクと別名を確認します。名前だけで所有元を決めず、編集、競合、不明点があれば
   変更前に停止します。既存の呼び出し元と更新対象の両方を確認します。Delivery は起票の手順を使い、
   GitHub の起票は Start を推薦します。除外により呼び出し元、入口、資料の対応が崩れる場合は
   移動前に停止し、必要な組を含む対象 profile をまとめて再出力します。
2. 旧ツリー、ルール、マニフェスト、ローカル編集を検索対象外に退避して検証します。
   置換・廃止する旧バンドルの管理対象と確認できたディレクトリだけを移し、無関係な
   項目には触れません。空いた先へパッケージごとにコピーし、既存の指示を残して
   ルールを統合します。呼び出し元も更新します。
3. 配布対象の入口と選択した内部パッケージを一緒に切り替えます。
   `task-delivery` は `base`、Start、Publish、対象なら GitHub サイクル、各サービスの
   `references/task-delivery.md` と一緒に切り替えます。GitHub は `scripts/compare-pr-diff.mjs`、
   Azure は `scripts/pr-screenshots.mjs` と `references/merge-and-state.md` も含みます。
   `github-issue-delivery` と `azure-devops-work-item-delivery` は別名を残さず退役します。
   残す手順が旧名や旧版の資料・スクリプトを必要とする場合は停止します。
   `worktree-cleanup` は対象の Delivery、各サービスの `references/worktree-cleanup.md`、
   `delivery-common`、`worktree-runtime-cleanup` と一緒に切り替えます。
   `github-worktree-cleanup` と `azure-devops-worktree-cleanup` は別名を残さず退役します。
   一部だけの更新で呼び出し元が必要な手順を失う場合は、変更前に停止します。
   `pr-publish` は `task-delivery`、GitHub の複合手順、共通の公開手順、対象の
   `references/pr-publish.md`、`pr-create` と一緒に切り替えます。
   `github-pr-publish` と `azure-devops-pr-publish` は別名を残さず退役します。
   `pr-create` を含む場合は、対象の Publish と `references/pr-create.md` を同時に切り替え、
   `github-pr-create` と `azure-devops-pr-create` を退役します。GitHub では
   `github-common/scripts/create-with-screenshots.mjs` も確認します。
   旧 Publish が旧入口を必要とする場合など、一部だけの更新で呼び出せなくなるときは変更前に止めます。
   `pr-review` を含む場合は `github-pr-review` と `azure-devops-pr-review` を退役し、
   選択したサービスの `references/pr-review.md` と同時に切り替えます。
   `task-triage` なら
   `github-issue-triage` と `azure-devops-work-item-triage`、`task-spec-review` なら
   `github-issue-review` と `azure-devops-work-item-review` を退役します。`task-create` なら
   `github-issue-create` と `azure-devops-work-item-create` を退役し、
   選択した `references/create.md` と Delivery も切り替えます。`task-start` なら
   `github-issue-start` と `azure-devops-work-item-start` を退役し、Start の資料と
   Delivery、GitHub の起票、推薦の例も一緒に切り替えます。推薦だけを
   導入する場合も内部資料を切り替えます。対象外の手順や無関係な項目は残します。
   退役予定の Review を旧版の推薦が使っている場合は変更前に止めます。
   各ホストの新しいセッションでルールの読み込み、対象の資料、退役した名前が
   利用できないことを確認し、旧依頼は停止したままにします。
4. 復旧時も同じ照合を行い、後から加えた編集を別途保全します。確認済みの新版を移し、
   旧ツリー、ルール、呼び出し元を正確に戻します。どちらの方向にも上書きコピーは使いません。
   新しいセッションで旧一覧とルールを退避内容と比較します。Review 内の
   `references/triage.md` は退避時にあった場合だけ復元し、無関係なファイルには触れません。

ルールファイルは Node で組み立て、`ai-rules/scripts/compose-rules.sh <agent>` を `--with-metadata` なしで実行した結果と同じ内容 (UTF-8 のバイトオーダーマークも含む。スクリプトの `grep` と同じく、バイトオーダーマークだけの上書きファイルも内容ありとして扱う) にします。これにより `setup.ps1` からも Bash なしで export できます。`ai-rules/base/global.md` はそのまま共有します。

外部 skill はコピーしません。マニフェストに `{source, skills}` として記録し、README に source ごとの `npx skills add <source> --skill <name> ... --agent <agent>` コマンドを、各引数をシェル用に引用し、setup 自身と同じくコピーでインストールする `--copy` を付けて載せます。Export が受け付けるのは `owner/repo` 形式の source と単純な skill 名だけなので、profile からこれらのコマンドにシェル構文を入れることはできません。README では、これらのコマンドをどのプロジェクトにも属さない新しい空のディレクトリで実行するよう案内します。`npx` はカレントディレクトリからコマンドと npm の設定を解決するためで、setup 自身のインストールも同じように分離しています。`skills-lock.json` は `skills` CLI の管理物のままにし、export ではコピーも生成もしません。

### 依存 skill の追加

ある local skill のファイル内の参照を、そのファイルのディレクトリから解決して別の local skill の中を指すとき、その skill に依存しているとみなします。例: `SKILL.md` 内の `../delivery-common/scripts/check-branch-name.mjs` ([共有スクリプト](#共有スクリプト) を参照)。Export はこうした skill を推移的に追加し、`Added as a dependency: <skill> (required by <skills>)` と表示して、`origin: "dependency"` として記録します。

参照は、空白、引用符、バッククォート、括弧のあとに続く 1 つ以上の `../` で始まり、次の区切り文字までを指します。最初の名前の要素は英字、数字、`_`、`%` のいずれかで始まる必要があるので、スクリプト内の `../../.agents/skills` のような隠しパスは参照とみなしません。文末の句読点と `#anchor` は除き、末尾の `..` は残します。Export は参照元ファイルのディレクトリから要素を 1 つずつ解決するので、`missing/..` は失敗します。後ろにパスが続く要素 (末尾の `/` や `..` を含む) はディレクトリでなければならないので、`SKILL.md/` や `SKILL.md/../x` も失敗します。%-エンコードされた参照はデコードした形でも解決を試みます。依存の抽出とバンドルの検査は同じパーサーを使います。

コピー後、バンドル内 skill の参照はすべて、バンドルの `skills/` 内に存在するパスを指す必要があります。存在しないファイル、選択されていない skill、`evals/` 内のファイルへの参照があると export は失敗します。依存として追加した skill の名前が、選択した外部 skill の名前と同じ場合も名前の衝突として失敗します。

本文で skill 名に触れているだけ (たとえば `change-review` を実行する workflow skill) では依存とみなしません。名前の言及は provider の境界をまたぎます。`delivery-common` は GitHub と Azure DevOps の両方の skill 名に触れているので、名前をたどるとほぼすべての workflow skill がどのバンドルにも入ってしまいます。こうした skill はインストールと同じく profile で選びます。たとえば `github` 単体ではなく `base,github` を指定します。

### マニフェスト

`skills-bundle.json`:

```json
{
  "schemaVersion": 1,
  "generatedBy": "dotfiles setup skills export",
  "requestedProfiles": ["github"],
  "expandedProfiles": ["github"],
  "agents": ["codex", "claude-code"],
  "local": [
    { "name": "delivery-common", "origin": "dependency", "requiredBy": ["task-delivery"] },
    { "name": "task-delivery", "origin": "profile" }
  ],
  "excluded": [],
  "external": [{ "source": "owner/repo", "skills": ["name"] }],
  "rules": ["AGENTS.md", "CLAUDE.md"],
  "files": ["AGENTS.md", "CLAUDE.md", "README.md", "skills-bundle.json", "skills/delivery-common/SKILL.md"]
}
```

`files` には export が書いたすべてのファイルを、`/` 区切りでソートして記録します。出力は決定的で、タイムスタンプや絶対パスを含みません。有効なマニフェストの定義は 1 つだけです。Export は書き出す前に自分のマニフェストをこの定義で確認し、`--force` もマニフェストがこの定義を満たす場合だけ以前のバンドルとして受け入れます。そのため、export が書いたバンドルは後の export でいつでも置き換えられます。

### 出力ディレクトリ

Export はバンドルのすべてのファイルをメモリに読み込み、何かを書き込む前にそこで個人情報チェックを行います。その後、読み込んだ内容から `<out>` の隣にステージングディレクトリを書き出し、ステージングした内容がマニフェストと一致することとリンクが解決できることを確認してから、所定の場所に移動します。大文字小文字だけが異なるバンドル内のパス (たとえば `Gamma` と `gamma` の 2 つの skill) は、何かを書き込む前に失敗します。ステージングと退避用のディレクトリは `<out>` の隣の短い名前 (`.skx-s…`、`.skx-b…`) を使うので、有効な `--out` の名前ならどれでも `--force` で置き換えられます。どこかで失敗した場合はステージングディレクトリを削除し、`<out>` は元のまま残します。

Linux と macOS では、`<out>` の直接の親ディレクトリが、sticky ビットなしで他のユーザーから書き込み可能な場合や、自分と root 以外のユーザーが所有し書き込み可能な場合、export は書き込みを拒否します。そのような親はほぼ確実にパスの指定ミスだからです。`/tmp` のような sticky ビット付きの共有ディレクトリは使えます。Windows ではこの確認を行いません。

- `<out>` が存在しないか空なら、そこに書き出します。
- `<out>` が空でなければ、`--force` がない限り失敗します。
- `--force` で置き換えるのは、`<out>` が以前のバンドルの場合だけです。つまり `skills-bundle.json` が通常のファイルで、有効なマニフェスト (文書どおりのフィールドだけを持つスキーマバージョン 1。要求した各 profile が `expandedProfiles` に含まれ、依存 skill には必要とする列挙済みの skill が記録され、`excluded` と `local` が重ならず、`rules` が `agents` と一致し、`files` が `README.md`、マニフェスト、ルールファイル、列挙された各 skill の最上位 `evals/` 以外のファイルだけからなる) を持ち、ディレクトリ内のすべてのファイルを列挙している必要があります。手で追加したメモや `.git/` などそれ以外のエントリがあると `--force` でも失敗し、エラーでそのエントリを示します。Export が書いていないファイルを消すことはありません。
- 既存のディレクトリ (空のディレクトリまたは以前のバンドル) を置き換えるときは、まずそれを退避し、退避したディレクトリをもう一度検査してから新しいバンドルを配置します。それまでに失敗した場合は、退避したディレクトリを元に戻します。配置後は、その検査で見たファイルだけを削除し、空になったディレクトリを削除します。それ以外のものが残った場合も export は成功として終了し、新しいバンドルを配置したことと古いディレクトリの残っている場所を警告で示します。

### 個人情報チェック

バンドルを所定の場所へ移動する前に、すべてのファイルのパスと内容を大文字小文字を区別せずに検査し、次のものを探します。

- setup が使い得るホームディレクトリ (`SETUP_HOME`、`HOME`、`USERPROFILE`、`setup.ps1` の `CUSTOM_HOME`、OS のホーム、アカウントのホームディレクトリ)。それぞれ与えられたとおりの形、末尾の区切り文字を除いた形、実パスを対象にします。どちらのパス区切り文字の形も、JSON や JavaScript でエスケープした形 (二重のバックスラッシュ、`\/`) も対象にします。`setup.ps1` は明示的に設定された `SETUP_HOME` を維持します。
- dotfiles リポジトリで読んだ `git config user.name` と `user.email`。未設定のキーは対象外ですが、`git` がない場合やその他の読み取りエラーでは export は失敗します。この読み取りでは、git に別のリポジトリを指させたり設定を注入したりする変数 (Windows では名前の大文字小文字を区別しません。`GIT_DIR`、`GIT_WORK_TREE`、`GIT_CONFIG`、`GIT_CONFIG_PARAMETERS`、`GIT_CONFIG_COUNT` とそのキーと値など) を除くので、dotfiles リポジトリの設定とグローバル・システムの設定を読みます。Windows では `git` を `PATH` から探し、カレントディレクトリからは実行しません。
- 個人マーカーファイルの各マーカー

個人マーカーファイルは、どの OS でも `${XDG_CONFIG_HOME:-$HOME/.config}/dotfiles/export-personal-markers` です。`XDG_CONFIG_HOME` がない場合、上記の各ホームディレクトリの下から読みます。1 行に 1 つのマーカーを文字どおり書きます。空行と `#` で始まる行は無視します。マーカー自体が個人情報なので、このファイルはリポジトリの外に置きます。既定のファイルがなくても構いません。`SETUP_EXPORT_PERSONAL_MARKERS_FILE` でパスを上書きでき、値が空の場合や指定したファイルが存在しない場合、export は失敗します。

バンドルのすべてのファイル、マーカーファイル、ルールファイルは、NUL 文字を含まない厳密な UTF-8 である必要があります。UTF-16 やバイナリデータなどそれ以外のものは、検査しないまま通すのではなく export を失敗させます。既定のマーカーファイルを読み飛ばすのは、そのパスに何も存在しない場合だけです。壊れたリンク、その他の読み取りエラー、マーカーのパスが通常のファイルでない場合は export を失敗させます。マーカーファイルのエラーは、ファイルの役割 (既定または上書き) とエラーコードだけを示し、パスは表示しません。

一致があると export は失敗し、`skills/x/SKILL.md: git user.email` のようにファイルと一致の種類を示します。マーカーごとに 1 つの大文字小文字を区別しない照合を、検査と伏字の両方に使うので、検査で見つかったものは必ず伏字になり、一致した値そのものは表示しません。マーカーは引数の解析より前に、読み込んだ順にすぐ登録し、引数エラーや選択結果の表示を含むすべてのメッセージで、ホームパスは `<home>`、その他のマーカーは `<redacted>` に置き換えます。

## External Skills

Project scope では公式 CLI を使います。

```sh
npx skills add <owner/repo> \
  --skill <name> \
  --agent codex \
  --agent claude-code \
  --copy \
  --yes
```

setup はこれを project 外の private なステージングディレクトリで実行し、生成された `skills-lock.json` と agent skill ディレクトリを project に移動します。

既存の `skills-lock.json` や agent skill directory を置き換える場合は、事前に backup を作り、install に失敗したら復元します。Install が成功した場合は、選択した profile で再作成されなかった既存の agent skill entry を戻します。Profile 管理の skill と同じ名前の entry は、ローカルで編集したコピーであっても profile 管理版に置き換えます。以前の entry は backup にだけ残り、それが編集済みのコピーだった場合は `Replaced locally edited skill copy` の warning で backup 内の entry を示します。ただし、選択されなくなった、または存在しなくなった skill を指す `skills/local` へのリンクと、その未編集の管理コピーは戻さず、backup にだけ残します。それらの skill の編集済みのコピーは warning を出して残します。予約名の既存 entry も他の entry と同様に戻します。予約名で失敗するのは install が生成した entry だけです。Git の dirty state は warning に留め、実行自体は止めません。

どちらの scope でも、`npx skills add` は project や `/tmp` のような共有 temp directory ではなく、実行ごとに作る private directory で実行します。npm cache と project の backup も同じユーザー専用の場所に置きます。Linux では `$XDG_CACHE_HOME` または `~/.cache`、macOS では `$TMPDIR`、Windows では `%TEMP%` です。Cache は `dotfiles-skills-npm-cache/` で、実行をまたいで再利用します。Backup は `dotfiles-skills-backup/<project directory 名>/` に置き、install が成功しても残します。`$TMPDIR` と `%TEMP%` は絶対 path でなければならず、`%TEMP%` は network share (`\\server\share`、またはそれを割り当てた drive letter)、device path、drive のない path (`\Temp`) ではなく local drive 上 (`C:\...` または `\\?\C:\...`) でなければなりません。これらの directory は作成する前にすべて確認するため、止まった場合に新しい directory は残りません。これらの値が条件を満たさない場合、その場所が project 内にある場合 (Windows と、大文字小文字を区別しない macOS の volume では、大文字小文字の違いを無視します)、その場所か上位の directory が他のユーザーの所有か他のユーザーから書き込み可能な場合、その directory が group から書き込み可能で、自分が所有し自分の user-private group (自分の名前を持つ primary group で、`/etc/passwd` と `/etc/group` に他の member がいないもの) に属する directory ではない場合 (macOS では group から書き込み可能な directory はすべて対象)、または project 内の `.agents`、`.claude`、agent skill directory、`skills-lock.json`、`.agents/skills-profile.json` が symbolic link の場合は、リンク先が project の内外どちらでも、リンク切れでも、何も変更せずに止まります。

外部インストール後は、指定した各スキルの `SKILL.md` が存在することを確認します。欠落時は user view を入れ替えず、project scope では既存のバックアップを復元します。`profile validate` は設定の構造を確認するもので、配布元の存在確認や実行評価は行いません。

user scope では、各インストールが生成したエントリを、指定していないものも含めてすべて1つのステージング view にコピーします。2つのインストールが同じ名前のエントリを生成した場合は `skill entry collision in user staging: <entry> (<earlier source>, <later source>)` で失敗し、user view を入れ替えません。インストールがそのステージングディレクトリの `.agents/skills` または `.agents` をシンボリックリンク、またはディレクトリ以外のものにした場合は、`skill entry collision in user staging: <path> (<source>, symbolic link)` または `skill entry collision in user staging: <path> (<source>, not a directory)` で失敗し、そこから何もコピーせず、user view を入れ替えません。

project scope では、各インストールを1つのプライベートディレクトリで順に実行します。先のインストールが生成したエントリを後のインストールが削除、置き換え、またはその中身を変更した場合 (ファイルのその場での書き換え、ファイルの追加、権限の変更など) は、内容が同じでも `skill entry collision in project install: <entry> (<earlier source>, <later source>)` で失敗し、backup から project を復元します。インストールがそのディレクトリの `.agents/skills`、`.claude/skills`、`.agents`、`.claude` をシンボリックリンク、またはディレクトリ以外のものにした場合は、`skill entry collision in project install: <path> (<source>, symbolic link)` または `skill entry collision in project install: <path> (<source>, not a directory)` で失敗し、backup から project を復元します。

## Local Skills

Local skill は `skills/local/<name>` に置き、dotfiles が正本です。

選択した各 local skill はチェックアウト内の実際のディレクトリです。`skills/`、`skills/local/`、`skills/local/<name>` がシンボリックリンクの場合は、`skills/local/` 内の別の skill を指すものやリンク切れのものでも、`profile validate` とすべてのインストール (user scope、project scope、`--copy`) が、external のインストールや user view と project への変更の前に `<path> is a symbolic link; setup reads only real files in the dotfiles repository` で失敗します。Skill は dotfiles のチェックアウト内に解決される必要もあります。チェックアウト自体へは、`~/.dotfiles` から別のディレクトリへのリンクのように、リンク経由で到達してもかまいません。別の場所で skill を開発する場合は、リンクせずに `skills/local/<name>` へコピーします。Export も、`--exclude` の後に残る skill とその依存先に同じ規則を適用します。`--exclude` で外したリンクの skill では export は失敗しません。Skill ディレクトリ内のリンクは、インストールと検証では確認しません。

Project scope では、選択した agent の project skill ディレクトリに local skill を symlink します。

```text
repo/.agents/skills/<name> -> ~/.dotfiles/skills/local/<name>
repo/.claude/skills/<name> -> ~/.dotfiles/skills/local/<name>
```

User scope でも、生成した user profile view 内に local skill を symlink します。

Windows で symbolic link の権限がなく Node が project のリンクを作れない場合、setup はリンク全体について UAC 昇格を1回だけ要求します。昇格をキャンセルした場合や昇格できない場合 (Win32 code 5、740、1223、1314)、または昇格後もリンク権限がない場合はコピーに切り替えます。それ以外の昇格の失敗では setup を止め、backup から project を復元します。

`--copy` (`.\setup.ps1` では `-Copy`) を付けると、どの platform でも、リンクや昇格を試さずに最初から project の local skill をコピーとしてインストールします。`--scope project` でのみ使え、user scope では `--copy is supported only for project scope` で失敗します。`.\setup.ps1 skills -Copy` の user scope では、PowerShell 側で user scope のリンクをコピーにします。各実行はその実行のフラグに従います。`--copy` 付きで実行すると既存の project のリンクをコピーに置き換え、その後 `--copy` なしで実行すると再びリンクを作ります。

各コピーは通常のディレクトリで、隣にソースと内容を記録した `.dotfiles-copy-<name>.json` marker を置きます。コピーはソースの編集に追従しません。更新手順は[自作スキルの更新とロールバック](#自作スキルの更新とロールバック)を参照してください。

Target path がすでに存在し、それが dotfiles 管理の symlink ではない場合は、上書きせずエラーにします。local skill は external のインストールより優先しません。インストールが local skill と同じ名前のエントリを生成した場合は `skill entry collision in user staging: <entry> (<source>, local)` または `skill entry collision in project install: <entry> (<source>, local)` で失敗し、user view を入れ替えず、project を復元します。

Skill 名は選択した profile 全体で一意にします。local skill は external skill と同じ名前にできず、2つの external source が同じ名前を提供することもできません。`profile validate` とインストールは、external のインストールを始める前に衝突を検出して失敗します。`review` や `code-review` のように、ホストや広く使われている skill 集がすでに使っている汎用名は避けます。

[名前と対象の選び方](skill-composition.ja.md#名前と対象をどう選ぶか)では、外部の `code-review` とローカルのレビュー、推薦スキルを例に、呼び出しの条件と移動前の互換性確認を説明します。

## Agents

Profile selection と agent selection は分離します。

Default agents:

```text
codex
claude-code
```

例:

```sh
~/.dotfiles/setup.sh skills --scope project --profile office
~/.dotfiles/setup.sh skills --scope project --profile office --agent codex
```

### Skill の description の長さ

[Agent Skills の仕様](https://agentskills.io/specification#description-field) では
`description` の上限は1,024文字です。CLI がより長い説明を読み込んでも、
モデルに渡す skill 一覧では切り詰められることがあります。

2026-11-29 に、1回につき1つの合成 skill を project scope に置いて測定しました。
各 CLI の一覧と、ローカルのテスト用エンドポイントで取得した最初のモデルリクエストを、
項目ごとの既定の上限で比較しました。

| 説明の長さ（ASCII） | Codex CLI 0.172.0 のモデルリクエスト | Claude Code 2.1.332 のモデルリクエスト |
|---|---|---|
| 1,000 | 全文 | 全文 |
| 1,024 | 全文 | 全文 |
| 1,100 | 切り詰め | 全文 |
| 1,200 | 切り詰め | 全文 |

- **Codex。** `skills/list` の一覧は4つの長さすべてで全文を返しました。
  モデルリクエストには Unicode の1,024コードポイントまでが全文入り、
  1,025以上では先頭の1,021コードポイントに `...` が付きました。
- **Claude Code。** 初期の一覧に4つの長さすべてで skill 名が載りました。
  モデルリクエストには1,536 UTF-16コード単位までが全文入り、それを超える項目は
  先頭の1,535コード単位に `…` が付きました。`when_to_use` がある場合は
  区切りの ` - ` とともに同じ上限に含まれます。項目ごとの上限は設定で変更でき、
  一覧全体には別の上限があります。
  [Claude Code の skill ドキュメント](https://code.claude.com/docs/en/skills#skill-descriptions-are-cut-short)

両 CLI とも、切り詰め時にモデルリクエストには skill 名が残り、説明の長さに関する
警告は観測されませんでした。今回測定したのは1件ごとの上限です。一覧への掲載で
確認できるのは skill が検出されたことまでです。

`base` の local skill 38件、`github` の local skill 14件、インストール済みの
user view にある `base` 指定の external skill 27件を確認しました。測定した上限を
超えたのは変更前に1,154文字だった `delivery-common` の説明だけでした。
1,023文字に収めた変更後は両方のモデルリクエストに全文が入りました。
`principles` の説明は1,017文字でした。setup テストでは、
`base` と `github` が選ぶリポジトリ内の skill に両方の上限を検査します。
検査では YAML を読み取った値の前後の空白を除き、内部の空白を数えます。
external skill の確認範囲は測定時にインストールされていたコピーです。

## Metadata

Dotfiles 独自の project metadata は次に書きます。

```text
repo/.agents/skills-profile.json
```

Metadata に記録するもの:

- requested profiles
- expanded profiles
- selected agents
- external install plan
- local skill links
- 必要なら generator name/version

Dotfiles 独自 metadata は `skills-lock.json` には入れません。
