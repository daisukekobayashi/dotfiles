# エージェントはスキルをどう組み合わせるか

[English](skill-composition.md) · [用語集](../GLOSSARY.md)

エージェントは計画を立て直せます。では、PR を作れないとき、計画に push を加えてよいでしょうか。
同じエージェントが同じ作業ツリーと GitHub のツールを使えても、答えはユーザーの依頼によって変わります。

ここでは、既存のスキルを読み解くための設計モデルを示します。実際の呼び出しにはリンク先の手順が適用されます。
名前、権限、インストール方法は変わりません。実行方式の選択も保留します。

## 誰が決めるか

ユーザーは成果と対象を指定し、本人の判断が必要な事項を決めます。
エージェントは成果を得るための計画を立てます。選んだワークフローで順序、必須の成果、承認、停止条件が決まっていれば、
計画はその制約に従います。エージェントは特定のワークフローを指定されていないタスクでも計画を立てられます。

能力（capability）は呼び出し元にとってそれだけで役立つ成果を返します。
その成果を得るための個々の操作と、プロバイダー固有の成功判定を受け持ちます。
結果をタスク全体の進行にどう反映するかは呼び出し元が決めます。
[委任時](../skills/local/delivery-common/SKILL.md#delegated-authorization)には、
元の依頼、正確な対象、取得済みの承認を一緒に引き継ぎます。委任先のスキル自身の制約も引き続き適用されます。
スキルを発見しただけで権限は増えません。

### ユーザーが issue のデリバリーを選ぶ場合

1. ユーザーが1件の issue を指定して [`github-issue-delivery`](../skills/local/github-issue-delivery/SKILL.md) を依頼します。
   コーディネーターは issue、ブランチ、作業ツリーの対応を管理します。
   ワーカーが設計案を作り、コーディネーターが重要な判断をユーザーに確認します。
   判断が決まると、ワーカーが実装と検証の計画を立てます。
2. 必須のローカルレビューで、修正が別の呼び出し元にも影響すると分かりました。
   コーディネーターが指摘を評価します。合意した範囲内なら、ワーカーは両方の呼び出し元を対象に計画を見直し、回帰テストを追加できます。
   合意した契約を変える必要があれば、先にユーザーに確認します。
   コーディネーターは新しい HEAD に対する[レビュー範囲](../skills/local/delivery-common/references/local-review.md#repeat-and-advance)を確認します。
   限定的な修正なら重点を絞った再レビューで確認できます。変更範囲が大きく変われば、再び全体をレビューします。
   必要な作業が残ったまま回数の上限に達すれば、そこで止まります。
3. 公開前の確認を終えると、委任を受けたエージェントがブランチと PR を公開します。
   コーディネーターは公開した HEAD を検証し、ホスト側のレビューが必要か判断します。
   公開の承認だけではマージできません。ユーザーが具体的なマージと削除対象を承認します。
   両方を一度に確認できるのは[手順で認められた場合](../skills/local/delivery-common/references/completion.md#merge-confirmation)だけです。

### エージェントが計画を立てる場合

プロファイル内のスキル間の参照を変えたのでどのテストを実行すればよいか、ユーザーが尋ねます。
エージェントは [`repo-execution-context`](../skills/local/repo-execution-context/SKILL.md) を使い、
[テストの対応表](testing.md#where-to-add-setup-tests)を確認して、
[セットアップ](../AGENTS.md#verification)後にリポジトリのルートで実行する
`node --test setup/test/skills-wiring-profiles.test.mjs` を返せます。
これで質問に答えられます。テストはまだ実行していません。
実行も依頼されれば、前提が変わらない限りその選択を再利用できます。
文書からインストール処理に対象が変われば、対応表を見直し `skills-runtime.test.mjs` を検討します。
レビューの提案もベースの版で指定された要注意パスに照らして見直します。

### 必要なレビューを尋ねる場合

特定の変更について、[レビューの要件](../skills/local/delivery-common/references/risk-tier.md#review-requirements)を参照し、
比較元、対象、必要なレビュー、不明点を報告します。
助言だけの依頼ではテスト、レビュー、デリバリーを開始しません。
実装と `$change-review` までの依頼なら公開前に止まります。
ビルドが成功しても CLI が古い値を表示したら、出力の検証に失敗したと報告します。

その後、作業対象のファイルを編集し、まだコミットしていないとします。
[再利用できる証拠](../skills/local/delivery-common/references/completion.md#reusable-evidence)を確認すると、
合意した設計とコミット済みの変更に対するレビューは引き続き有効です。
編集したファイルには再検証が必要です。明示的に依頼されたデリバリーを再開すると、
HEAD が同じでも一度限りのセキュリティレビュー免除は失効します。

### 同じ PR 作成を二つの計画から使う場合

公開済みブランチで [`github-pr-create`](../skills/local/github-pr-create/SKILL.md) を直接依頼すると、
新規または既存の PR を検証して URL を返せます。重複の照会と head リポジトリの確認は内部の操作です。
別リポジトリから PR を作る際に head に所有者を付けるといった GitHub 固有の処理もここが受け持ちます。
既存 PR の head リポジトリが対象と一致すると確認できない場合は、作成を止めます。

ブランチが未公開で PR を作れない場合、エージェントは理由を報告して止まります。
対象ブランチを指定して [`github-pr-publish`](../skills/local/github-pr-publish/SKILL.md) を明示的に依頼すると、
適用される承認規則の範囲で検証、必要なコミット、通常の push まで含まれます。
公開の手順がこれらの順序を決め、特定したリモートと head リポジトリを PR 作成に渡し、結果を検証します。
どちらの依頼にもレビューの依頼やマージは含まれません。

## 名前と対象をどう選ぶか

新しいローカルスキルには、呼び出し元が求める成果を短く表す名前を付けます。
作業の違いを示す必要があるときはプロバイダー名を加えます。既存の入口と外部スキルの名前は保ちます。
ローカル名に一律の接頭辞を付けたり、外部スキルに別名を付けたりすると、利用者が別の命名体系も覚えることになります。

たとえば [`base`](../skills/profiles/base.json) はすでに `mattpocock/skills` の `triage` を提供しています。
このワークフローは issue を更新することがあります。ローカルの
[`github-issue-triage`](../skills/local/github-issue-triage/SKILL.md) は次の作業を推薦し、
issue の変更も実装の開始もしません。推薦を共通化する場合の候補名 `task-triage` は衝突を避けられますが、
推薦に限ることは別途明示する必要があります。現時点でこの名前の入口はありません。

将来、この候補に対して「現在のプロジェクトで未完了の項目から次の作業を推薦して」と依頼した場合を考えます。
ここでは対象を選ぶ例を示し、引数の書式や保存形式は保留します。

| 入力 | 呼び出し元ができること |
| --- | --- |
| ユーザーが GitHub を指定した、または委任元が GitHub リポジトリを確定済み | 指定されたプロバイダーと確定済みのリポジトリを引き継ぎ、issue を読む前に作業ツリーの情報と照合します。 |
| どちらも指定がなく、作業ツリーから GitHub の対象が一つだけ確認できる | 対象を示して許可された読み取りを進めます。推薦を返し、issue は変更しません。 |
| 対象を特定できない、または候補が複数残る | 接続前に足りないプロバイダー名やプロジェクト名を尋ねるか、どの候補を選ぶか確認します。 |
| 依頼、委任された対象、リポジトリの情報が食い違う | 停止して相違を報告します。他のプロバイダーに切り替えたり承認を流用したりしません。対象が指定されても[プロバイダー固有の確認](../skills/local/azure-devops-common/references/context.md#repository-resolution)は必要です。 |

### どのような利用が許されるか

- **明示指定のみ**。GitHub のリモートが見つかっても、`github-issue-triage` の呼び出しにはユーザーによる名前の指定が必要です。
- **エージェントが選択可能**。先ほどのテストの例では、コマンドが不明なときにタスクの範囲で `repo-execution-context` を選べます。
- **委任**。明示的な公開依頼を受けた `github-pr-publish` は、元の依頼、正確なブランチとベース、特定したリポジトリ、取得済みの承認を渡して `github-pr-create` を呼べます。作成側に push は許されません。
- **参照専用**。優先順位を付けるスキルは [`triage-common`](../skills/local/triage-common/SKILL.md) の規則を読みます。直接は呼び出せません。規則を読むだけで操作の権限は得られません。

### スキルと一緒に何が必要か

公開の例を両方向からたどります。公開側は検証済みの PR を得るために作成を**呼び出します**。
作成側は[デリバリーの画像規則](../skills/local/github-issue-delivery/SKILL.md#verification-screenshots)を**参照**しますが、
デリバリーを開始しません。単独での作成では何も添付しません。
デリバリーで新規 PR に画像を添付する場合、公開側が確認済みの画像選択、そのダイジェストと画像・送信先ごとの個別承認を引き継ぎます。
PR に2枚のうち1枚目しかなければ、PR と確認済みの送信結果を保ちます。
2枚目が見当たらないだけでは送信を試みたかどうかも分かりません。
不明点をコーディネーターに戻して照合します。PR の再作成や結果が不明な画像の再送はしません。

**実行時の前提**には本文で名前を指定するものがあります。コミットが必要なとき、公開側は
`base` が提供する `github/awesome-copilot` の `git-commit` を使います。
**配布時の依存関係**は、規則への相対リンクからも生じます。
[エクスポート](skills-profiles.ja.md#export)はローカルスキル間の相対リンクをたどります。
`github` 単独のエクスポートでは `git-commit` は揃いません。必要なときに使えなければ、コミット前にその旨を報告して止めます。

### スキルを移動する前に

[移行前の互換性の基準](testing.md#skill-compatibility-before-migration)と移動案を比較します。

- 名前、呼び出し制限、呼び出し元、規則や補助ツールへの相対パス、プロファイル単独・併用時の解決結果を保ちます。
  ユーザー用・プロジェクト用の新規・既存インストールでリンクとコピーの更新を確認し、エクスポート後の参照と必要な外部スキルも確認します。
- 権限を定めるファイルは移動先でも[レビュー対象](../REVIEW.md#what-failure-looks-like)に含めます。
  レビュー担当の選択を確認し、部分成功を含む同じ入力で再現します。未確認の挙動は分けて報告します。
- パスの切り替え前に、既存の利用者向けに更新方法と復旧方法を示します。
  再開時は記録した対象に対する書き込みを先に照合し、一致する証拠だけを再利用します。
  HEAD やローカルの入力が変わって古くなった検証はやり直します。
  レビュー手順を戻すときは呼び出し元と共通のガイドを一緒に前の版に戻します。
  進捗記録を保ち、実際の入力を再確認してから作業を続けます。


## 6つの役割の仮説を検討する

[プロファイル](skills-profiles.ja.md)はインストール対象を選びます。
次の役割は責務を表し、1つのスキル内で重なることがあります。

| 役割の候補 | 事例から分かること |
| --- | --- |
| Core | 承認の引き継ぎ方は共通の制約です。`delivery-common` はデリバリー固有のレビュー規則も含みます。同じスキルを参照しても、デリバリー外のテスト実行にその規則まで適用されるわけではありません。 |
| Principles | 原則は許された計画の中から選ぶ助けになります。小さな変更を好む原則で必須のレビューを省略できません。ワークフローに明記された義務は[原則の索引](adr/0004-adopt-pstack-principles-through-an-index.md#dependency-policy)がなくても有効です。 |
| Capabilities | コマンドを実行しない呼び出し元にも、実行方法を選ぶだけで役立ちます。 |
| Workflows | 公開は複数の手順をまとめるワークフローであり、デリバリーから見ればそれだけで役立つ成果を返します。 |
| Providers | GitHub の head の特定は PR 作成が担当し、デリバリーを先に進める判断はコーディネーターが担います。 |
| Tooling | プロファイルのインストールやスキルのエクスポートは多くのタスクを支えます。保守を依頼されたときは、保守自体が対象と承認を持つタスクになります。 |

## どの情報を引き継げるか

| 範囲 | 管理者と有効期間 | 再利用の条件 |
| --- | --- | --- |
| プロジェクト | 保守者が複数のタスクにわたってリポジトリの指示と対応コマンドを管理します。リビジョンと適用範囲に依存します。 | 対象の作業ツリーと指示を確認します。ラッパー、環境、対象範囲、根拠が変わればコマンドを見直します。 |
| セッション | ホストがセッション内の会話の文脈と利用可能なツールを管理します。 | 引き継ぎ後は利用可否を再確認します。同じ会話でも、ある対象への承認を別の対象に流用できません。 |
| タスク | 担当エージェントが呼び出しや中断をまたいで進捗を管理します。デリバリーではコーディネーターだけが[現在の状態](../skills/local/delivery-common/references/completion.md#progress-record)を記録します。 | 判断、レビュー回数、操作履歴を対象別に保ちます。証拠の再利用前にローカルとリモートの実際の状態を確認します。 |
| 呼び出し | 呼び出し元がその回の対象と入力を渡します。呼び出し先は引き渡しまで作業と結果に責任を持ちます。 | その回限りの仮定は引き継ぎません。検証済みの報告や外部への作用は残り得るため、呼び出し元がタスクに該当する内容を記録します。 |

たとえば PR 作成を送信した後、結果を記録する前にデリバリーが中断したとします。
コーディネーターは再試行に先立ち、[記録をプロバイダー側の状態と照合](../skills/local/delivery-common/references/completion.md#resume)します。
ワークフロー固有の確認に加え、HEAD、実行者、時刻、事前に把握していた作成物を確認します。
一致するものが一意に確認できれば成功を記録できます。
その未確定の操作から HEAD が変わった場合や、一致が曖昧な場合は再開を止めます。記録は証拠として残りますが、権限は増えません。

## ホストが提供するもの

[過去の CLI 実験](adr/0004-adopt-pstack-principles-through-an-index.md#keeping-the-principles-in-context)では、
Codex と Claude Code がスキルの説明を提示し、明示的に選んだ指示を実験中の会話に含めたことを確認しました。
文脈の圧縮後に何が残るか、モデルがどう判断するかは未確認です。
対応するホストは[エージェントの起動](../skills/local/delivery-common/references/phase-delegation.md#choose-the-agent)も提供します。
起動だけではワーカーに許された操作は決まりません。

どの事例でも、依頼と対象、誰が判断するか、証拠とみなせるもの、外部操作の結果が確定したかどうか、
誰が作業を再開または停止するかについて、共通の取り決めが要ります。
同じエージェントが続ける場合にも、新しいセッションが引き継ぐ場合にも必要です。

## 現在のスキルはどこまで適合しているか

[比較基準](testing.md#skill-compatibility-before-migration)は `d90b79d` です。
`beads`、`beads-issue-create`、`beads-issue-triage`、`beads-issue-worktree`、
`beads-merge-cleanup` の廃止後は11プロファイル、ローカル68件、外部の取得元と名前の組が64件です。
GitHub と Azure DevOps は引き続き `triage-common` を共有します。
[現在の期待値](../setup/test/skills-current.mjs)は[固定した一覧](../setup/test/skills-baseline.mjs)に廃止を反映します。
`workbench` は `base`、`docs`、`browser`、`research` を含みます。

### ローカルの責務

目的や制約を共有する項目を同じ行にまとめました。各項目は固有の成果を返すか、既存の呼び出し元に規則を提供します。
後述の worktree 準備を共通化するのは開始手順の2件です。

- **Task** は利用者の依頼と適用範囲が一致するときに選べます。**Named** は明示指定が必要です。
  **Full request** は対象を指定して手順全体を依頼します。
- **Delivery** と **delegated** は許可された呼び出し経路だけを追加します。
  [リスク区分](../skills/local/delivery-common/references/risk-tier.md#tier-procedure)と
  [任意手順の条件](../skills/local/delivery-common/references/optional-workflows.md#registry)に従います。
  **Reference** は資料としての参照です。[ホストのフラグ](../setup/test/skills-baseline.mjs)も別に適用します。
  たとえばデリバリーで割り当てられる3つの変更レビューも Codex では暗黙に選択できません。
- `principles` の導入時は、認識合わせ、設計、デリバリーで原則を参照します。
  デリバリーはリスク区分に応じてローカルレビュアーを選び、該当する検証手順が利用可能なら使い、
  途中のコミットには `git-commit` を使います。補助手順の有無や任意手順で必須レビューを省略できません。
- GitHub では GitHub 固有の操作を使い、Azure DevOps の各手順は
  [Azure の対象解決](../skills/local/azure-devops-common/references/context.md)と CLI 拡張を使います。
  PR 手順の承認は `delivery-common` の規則に従って引き継ぎます。
  Codex サイクルと指摘対応でスレッドの状態確認や書き戻しをするには、プロファイル外の `github:gh-address-comments` が必要です。

| ローカルの項目 | 呼び出し | 責務と依存関係 |
| --- | --- | --- |
| `repo-execution-context`, `local-runtime-port-isolation` | Task | プロジェクトの実行環境から推奨コマンドを選び、起動前にポートを分離する。それぞれ独立に使える基本機能。 |
| `find-unknowns` | Task | 設計前に読み取り専用で不明点を洗い出す。Codex では暗黙の呼び出しを禁止。 |
| `how`, `why` | Task | 挙動と経緯を読み取り専用で調べる。履歴や現在の実装の裏付けが足りないときに相互に利用。 |
| `learning-partner`, `writing-partner` | Task | 練習や執筆の依頼に応じて、本人の判断を引き出す。学習には分野別の資料がある。執筆は `docs` から導入。 |
| `shared-understanding` | Named, delivery | 設計前に意図を確認し、目標が定まらなければ`find-unknowns` か `grilling` を案内。 |
| `design-preflight-with-docs` | Task, delivery | `design-preflight` と `domain-modeling` を1回の対話にまとめる。 |
| `design-preflight` | Named, delegated | `grilling` の質問を設計上のリスクに絞る。文書化を伴う手順と全体のデリバリーからも選べる。 |
| `architect` | Task, delivery | `how`、`why` と利用可能な `codebase-design` でインターフェースを設計。設計だけでも利用できる。 |
| `arena` | Named, delivery | 独立した案を比較する。デリバリーでは High の設計案のみ。統合時は検証の原則を読む。 |
| `principles` | Task | 以下の各原則と `codebase-design`、`domain-modeling`、`karpathy-guidelines`、`tdd` などの既存指針を索引化。参照しただけで手順は始まらない。 |
| `principle-attack-the-premise`, `principle-fix-root-causes`, `principle-encode-lessons-in-structure`, `principle-prove-it-works`, `principle-explain-the-number` | Named, reference | 失敗と証拠に関する原則。教訓の仕組み化は検証の原則を参照。形式検証と計測へのリンクでも呼び出し条件を維持。 |
| `principle-build-the-lever`, `principle-experience-first`, `principle-laziness-protocol`, `principle-minimize-reader-load`, `principle-redesign-from-first-principles`, `principle-subtract-before-you-add` | Named, reference | 範囲、道具、設計の比較に使う独立した原則。 |
| `principle-boundary-discipline`, `principle-model-the-domain`, `principle-type-system-discipline`, `principle-make-operations-idempotent` | Named, reference | 入力、状態、操作の繰り返しについての独立した原則。 |
| `change-review`, `change-adversarial-review`, `change-security-review` | Named, delivery | 正しさ、失敗経路、セキュリティを別々に判定。報告や該当する再現手順は `delivery-common` に従う。Codex レビューでは `worktree-runtime-cleanup` のレビュープロセスに関する規則のみを使う。 |
| `interrogate` | Named | 読み取り専用のレビュー統合。通常・反証レビューの利用可能な基準だけを読み、両手順の起動や実験は行わない。 |
| `blast-radius` | Named, delivery | `how`、`why`、検証の原則、`delivery-common` の証拠規則で隔離実験を行う。デリバリーでは High のみ。修正しない。 |
| `benchmark-checklist`, `evaluate-skill` | Named, delivery | 数値の原則に照らして計測を確認するか、評価ケースでスキルを比較する。デリバリーでは性能の主張、または Medium 以上のスキル・指示変更がそれぞれの条件。 |
| `verification-audit`, `worktree-build-warmup` | Named | リポジトリの単発監査とビルド再利用のための保守手順。それぞれプロジェクトの証拠に基づいて変更する。 |
| `create-verification-skill`, `maintain-verification-skill` | Named | 作成側の検証契約と検証の原則に従い、プロジェクト向け検証手順を作成・更新。 |
| `create-formal-verification-skill`, `maintain-formal-verification-skill`, `statechart` | Named | 形式検証の作成・保守は `create-verification-skill` の保管規則を使う。生成する TLA+ の手順には、すべての結果を `statechart` で読むよう名前を明記する。未導入なら検査器の出力を直接読む。`statechart` は Lean の証明も説明する。 |
| `worktree-runtime-cleanup` | Named, delegated | 確認済みの実行時リソースを片付ける。両サービスの後片付けが手順全体を使う。Codex と Claude Code では暗黙の利用を制限。 |
| `delivery-common` | Reference | 共通手順、検査、復旧を管理。対象と承認は呼び出し元が保持。レビューと再現の規則は実行時の後片付けも参照。 |
| `azure-devops-common`, `triage-common` | Reference | それぞれ Azure の対象解決と両サービスの着手判断・順位付けを担当。直接呼び出せない。 |
| `github-issue-create`, `azure-devops-work-item-create` | Task | 各サービスで Issue か Work Item をプレビューし、確認後に作成。 |
| `github-issue-review`, `azure-devops-work-item-review`, `github-pr-review`, `azure-devops-pr-review` | Named | 実装前の範囲やマージ前の変更を読み取り専用で判断。投稿しない。 |
| `github-issue-triage`, `azure-devops-work-item-triage` | Named | `triage-common` の順位付け、詳細取得、並行グループの規則で読み取り専用の推薦を行う。 |
| `github-issue-start`, `azure-devops-work-item-start` | Task, delivery | サービス固有の根拠を集めて担当を割り当てる。後述の worktree 準備を共有し、セットアップが曖昧なら `repo-execution-context` を使う。 |
| `github-issue-delivery`, `azure-devops-work-item-delivery` | Full request | `delivery-common` を通して対応する開始、文書化を伴う設計、公開、後片付けを進める。GitHub のみ Codex のサイクルを追加。 |
| `github-pr-create`, `azure-devops-pr-create` | Named, delegated | 直接または公開手順から、push 済みブランチの PR を作成・再利用。GitHub はデリバリーの画像規則も参照。 |
| `github-pr-publish`, `azure-devops-pr-publish` | Named, delegated | 公開手順を共有し、必要な `git-commit` と各サービスの PR 作成を使う。デリバリーから委任可能。GitHub は下の2つの複合手順からも利用。 |
| `github-pr-review-request` | Named, delegated | 既存 PR に選択したレビューを依頼。下の2つの複合手順から委任できる。 |
| `github-pr-publish-and-ai-review-request` | Named | 公開とレビュー依頼を組み合わせる。一部だけ成功した場合も保持。 |
| `github-pr-codex-review-cycle` | Named, delivery | 公開、依頼、実際のレビュー、`github-pr-ai-review-followup` を組み合わせ、書き戻し順を守る。 |
| `github-pr-ai-review-followup` | Task, delegated | 呼び出し元の権限に従い指摘の判断、修正準備、書き戻しを担当。分類と証拠は `delivery-common` に従う。 |
| `github-worktree-cleanup`, `azure-devops-worktree-cleanup` | Task, delivery | 各サービスのマージ証拠と対象ごとの承認を確認。削除前に `delivery-common` の検査と `worktree-runtime-cleanup` を使う。 |

### 外部の責務

選択を管理するのは[プロファイル](../skills/profiles/)です。役割はここで想定する用途を示します。
上流の入口をそのまま使います。各組についてこのリポジトリで確認できる範囲は、ここに記したローカルからの利用と制限です。
上流側の呼び出し条件、推移的な依存関係、利用可否は未確認です。利用前に導入先の版で確認します。
選択だけでは呼び出しや書き込みは許可されません。

| 取得元 | 選択した名前 | このリポジトリでの役割 |
| --- | --- | --- |
| `anthropics/skills` | `frontend-design`, `webapp-testing` | `base` と `frontend` の UI 設計・試験。重複を除く。 |
| `anthropics/skills` | `docx`, `pdf`, `pptx`, `xlsx` | 文書や表計算のツール。 |
| `github/awesome-copilot` | `git-commit` | 公開・デリバリーで必要なコミットを承認範囲内で実施。 |
| `github/awesome-copilot` | `azure-devops-cli` | Azure DevOps の指針。CLI 拡張は別途必要。 |
| `mattpocock/skills` | `grilling`, `domain-modeling`, `codebase-design` | 前述のローカル手順が使う設計対話、用語、設計指針。 |
| `mattpocock/skills` | `triage`, `implement`, `handoff`, `to-spec`, `to-tickets`, `grill-me`, `grill-with-docs` | 計画・実行の独立した手順。ローカルの推薦は読み取り専用。設計対話は `grilling` を1回使う。 |
| `mattpocock/skills` | `ask-matt`, `code-review`, `diagnosing-bugs`, `improve-codebase-architecture`, `prototype`, `research`, `tdd`, `teach`, `wayfinder`, `writing-for-agents`, `setup-matt-pocock-skills` | 調査・実装・教育・セットアップの支援。`code-review` ではデリバリーのレビュー要件を満たせない。 |
| `forrestchang/andrej-karpathy-skills` | `karpathy-guidelines` | 開発原則。 |
| `upstash/context7` | `context7-cli` | ドキュメント検索。 |
| `microsoft/playwright-cli` | `playwright-cli` | ブラウザー自動化。 |
| `vercel-labs/agent-browser` | `agent-browser` | ブラウザー自動化。 |
| `browser-use/browser-use` | `browser-use` | ブラウザー自動化。 |
| `chromedevtools/chrome-devtools-mcp` | `chrome-devtools` | ブラウザー調査。 |
| `microsoft/azure-skills` | `appinsights-instrumentation`, `azure-ai`, `azure-compliance`, `azure-compute`, `azure-deploy`, `azure-diagnostics`, `azure-enterprise-infra-planner`, `azure-prepare`, `azure-quotas`, `azure-resource-lookup`, `azure-resource-visualizer`, `azure-storage`, `azure-upgrade`, `azure-validate` | Azure のサービス操作と計画。選択でデプロイの承認は得られない。 |
| `redis/agent-skills` | `redis-core` | Redis の指針。 |
| `supabase/agent-skills` | `supabase-postgres-best-practices` | PostgreSQL の指針。 |
| `ibelick/ui-skills` | `baseline-ui`, `fixing-accessibility`, `fixing-metadata`, `fixing-motion-performance` | UI 検査と修正。 |
| `remotion-dev/skills` | `remotion-best-practices` | 動画の指針。 |
| `coreyhaines31/marketingskills` | `seo-audit` | 検索最適化の監査。 |
| `sleekdotdesign/agent-skills` | `sleek-design-mobile-apps` | モバイル設計。 |
| `wshobson/agents` | `tailwind-design-system` | デザインシステムの指針。 |
| `vercel-labs/agent-skills` | `vercel-composition-patterns`, `vercel-react-best-practices`, `vercel-react-native-skills`, `web-design-guidelines` | コンポーネント、React、モバイル、ウェブ設計の指針。 |
| `karpathy/nanochat` | `read-arxiv-paper` | 論文読解。 |

### 開始手順を更新するとき

開始手順と Triage は[着手可否の判断](../skills/local/triage-common/references/readiness.md)を共有します。
単独では着手できても他の作業との重複が未確認の項目は、Triage では暫定候補として示せます。
並行で開始するときは、最初の worktree を作る前に依頼された組全体を確認します。
項目の版が変わらなくても、依存先の追加や未コミットの変更との重複で計画を見直す必要があります。
判断を再利用する前にこれらを再確認し、確認できなかった情報源を報告します。
テスト方法の相談で、新たな依存先が着手を妨げてもコマンドが引き続き有効なら、
着手できない理由と解消後に使えるコマンドを示し、実行はしません。対象ファイルが変わればコマンドを見直します。

両方の開始手順は、所有者、ベース、作成、upstream の判断に[共通の準備手順](../skills/local/delivery-common/references/worktree-preparation.md)を使います。
たとえば想定外の upstream は追跡先の ref がなくても停止します。
依存関係の取得、進行中の PR の照合、承認、セットアップ、担当への引き渡しは各入口が担います。
優先順位の推薦だけで作業を始めることはできません。

たとえば作業場所の準備だけを頼まれたら、対象、所有者、パス、ブランチ、ベースの参照とコミット、
upstream、新規作成か再利用かを返して終了します。再度の依頼では同じ情報を確認してから再利用します。
基準テストまでの依頼ではセットアップを行い、テスト結果を報告します。成功しても編集や担当への引き渡しは行いません。
基準テストが失敗した場合や実行できない場合は修復せずに停止します。
終了地点の指定がない通常の Start は、基準テストに成功すれば着手可能な作業を実装します。
Delivery 経由では担当への引き渡しと設計確認の順序を守ります。

`base,github` または `base,azure-devops` を使います。サービス単独の導入では `delivery-common` が不足します。
エクスポートなら相対参照で含まれますが、セットアップが曖昧なときに名前で呼ぶ `repo-execution-context` は不足することがあります。
同じ版からリンクとコピーを更新するか、再エクスポートします。参照先がない場合や版が混在する場合は worktree を変更する前に停止します。
整合していた版から入口と参照先を一緒に戻します。再開時は既存ブランチ、worktree の所有者、ベース、設定済みの upstream を確認し、
完了済みの作業を保ち、古くなった検証をやり直します。
