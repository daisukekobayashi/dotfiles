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

### エージェントが依頼から見つけるべき成果は何か

スキル名を指定しない依頼から考えます。ワークフローの手順を開く前に、役立つ成果と
**誰がどの条件で利用できるか**を特定できるでしょうか。そのセッションで見える説明も判断材料です。
ディスク上の入口や手順の途中にあるリンクだけでは、発見できたとは言えません。
利用経路を選んだ後は必要な手順を読みます。

- **規則の参照**で足りるのは、呼び出し元が入力を持ち、次の行動を決める場合です。
  Start と Triage は同じ着手可否の判断を別の目的に使い、互いを起動せずに済みます。
- **能力を見つけられるようにする**のは、別の計画でもその成果だけが役立つ場合です。
  共通規則を直接起動できなくても、Start の説明から着手可否を判断できると分かります。
  明示指定が必要な能力を見つけた場合は、依頼方法を案内できます。
- **ワークフローを残す**のは、省くと必須の順序、承認、復旧が失われる場合です。
  デリバリーは正しい版のレビューを調整します。公開は push を確認してから PR を作成します。
  どちらもより小さな能力を使えます。

呼び出し元が同じ判断を繰り返す場合は判断を抽出し、成果・権限・復旧方法が一致する経路だけを統合候補にします。
独立に変わる判断は分け、サービス固有の操作は各サービスに残します。
入口を廃止できるのは、各呼び出し元に必要な成果と保護がすべて残る場合だけです。
公開変更は代案、新旧の呼び出し、移行・復旧を比較して事前承認を受けます。権限や安全性の変更も事前承認が必要です。

### ユーザーが issue のデリバリーを選ぶ場合

1. ユーザーが1件の issue を指定して [`task-delivery`](../skills/local/task-delivery/SKILL.md) を依頼します。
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

### ユーザーがワークフローを指定する場合

[`agent-workflow`](../skills/local/agent-workflow/SKILL.md) は、`/agent-workflow delivery 12` のようにユーザーが名前を指定したときだけ始まります。
`SKILL.md` に全ワークフロー共通の規則を、`workflows/<name>.md` に各ワークフローの内容を置きます。
`task-delivery` と並行して使え、どちらも同じ `delivery-common` の規則とサービス別ガイドを読みます。

- プロジェクトは `.agents/workflows/<name>.md` でワークフローを上書き・追加できます。
  有効なのは、タスクの基点にコミットされた版だけです。`.agents/` を Git の対象外にしているリポジトリでは、`git add -f` で追加します。見出しは Completion、Required rules、
  Approvals、Suggested steps、After a failure の5つです。既存のワークフローに対して、前の3つは追加、後の2つは置き換えになります。
  先頭には `# タイトル` を1行だけ置けますが、無視されます。それ以外の見出しや見出しの外の文章があれば、作業前に止まります。
- ファイルは Markdown としてではなく、行ごとに読みます。`## ` で始まる行は、コードブロックの中でもセクションの見出しです。
  本文として書く場合は、`## ` の前に空白を1つ入れます。セクション名の見出しが字下げされている、リストなどの中にある、または下線で書かれている場合は止まります。
  その他の行はすべて直前のセクションに含まれるため、HTML コメントで書いた内容もエージェントに渡ります。
- `delivery` では、リスク区分が選ぶレビューを必ず実行します。他のワークフローは、手順に書かれたレビューだけを実行します。
  マージの前に、実行していないレビューと、機密性の高いパスに触れるかどうかをユーザーに伝えます。
  push だけで終わるワークフローでは、この一覧は表示されません。
- `delivery` は、認識合わせと設計の事前確認を対話で行います。`--auto understanding,preflight`（片方だけも可）を付けると、
  エージェントは質問せずに同じ作業を行い、自分の選択を実装前に一覧で示します。
  ユーザーにしか決められない点は質問し、リスクが High の設計確認は対話のままです。
- 依頼で承認されるのは、手順に含まれるコミット、push、PR の作成です。プロジェクトのファイルがデプロイなど
  それ以外も対象にする場合、エージェントは該当する項目を示し、実行ごとに一度了承を求めます。
  マージや後片付けなど、共通の確認は毎回行います。
- プロジェクトのファイルの内容や有無が、最後に取得したリモートの既定ブランチと違えば、始める前に確認します。プロジェクトのファイルを既定ブランチと比べられない場合も確認します。
  既定ブランチに含まれるコミットからタスク用のブランチを作る場合、この確認はありません。
- 合うワークフローがなければ、その場限りの計画を示して了承を待ちます。再開するには `/agent-workflow one-off <task>` と指定します。
- 記録は Git の対象外の `.agent-work/records/<workflow>/<task>/` に置きます。
  作業を中止したらエージェントに伝えてください。記録を中止済みにできます。
  同じタスクをもう一度始めるときは、終わった記録のフォルダーの名前を変えて残します。
  同じタスクに未完了の `task-delivery` の記録があれば、`agent-workflow` は止まります。逆方向の確認はありません。
  #660 までは、通常の依頼文で `task-delivery` が始まることがあるため、再開時は `/agent-workflow delivery <task>` と指定してください。

理由は [ADR 0010](adr/0010-attach-workflow-rules-to-actions.ja.md) にあります。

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
検証に [Prove It Works](../skills/local/principle-prove-it-works/SKILL.md) を適用し、ビルドした CLI を実行して出力を確かめます。
ビルドが成功しても古い値を表示したら、出力の検証に失敗したと報告します。

その後、作業対象のファイルを編集し、まだコミットしていないとします。
[再利用できる証拠](../skills/local/delivery-common/references/completion.md#reusable-evidence)を確認すると、
合意した設計とコミット済みの変更に対するレビューは引き続き有効です。
編集したファイルには再検証が必要です。明示的に依頼されたデリバリーを再開すると、
HEAD が同じでも一度限りのセキュリティレビュー免除は失効します。

### 同じ PR 作成を二つの計画から使う場合

公開済みブランチで [`pr-create`](../skills/local/pr-create/SKILL.md) を直接依頼すると、
新規または既存の PR を検証して URL を返せます。重複の照会と head リポジトリの確認は内部の操作です。
別リポジトリから PR を作る際に head に所有者を付けるといった GitHub 固有の処理もここが受け持ちます。
既存 PR の head リポジトリが対象と一致すると確認できない場合は、作成を止めます。

ブランチが未公開で PR を作れない場合、エージェントは理由を報告して止まります。
対象ブランチを指定して [`pr-publish`](../skills/local/pr-publish/SKILL.md) を明示的に依頼すると、
適用される承認規則の範囲で検証、必要なコミット、通常の push まで含まれます。
公開の手順がこれらの順序を決め、特定したリモートと head リポジトリを PR 作成に渡し、結果を検証します。
どちらの依頼にもレビューの依頼やマージは含まれません。

## 名前と対象をどう選ぶか

呼び出し元がどの結果で止まれるかを短い名前で表します。サービスが変わっても
結果と手順の境界が同じなら `pr-create` のように成果を示します。サービスに固有の
対象や操作に限る場合は、そのサービス名を加えます。特定のレビュアーだけが返せる
証拠が完了条件なら、その名前も加えます。依頼先を選べる場合は入力で指定します。

[レビュー4件](#レビューで引き継げる結果は何か608)はすべて GitHub の PR が対象なので
`github-pr-` を残します。`review-request` は受領、`publish-and-ai-review-request` は
公開と両方への依頼、`ai-review-followup` は既存の AI 指摘への対応を示します。
いずれも Codex と Copilot を扱えます。`codex-review-cycle` だけは Codex が
その head をレビューした証拠を待つため、レビュアー名が必要です。

外部名は維持します。既存の呼び出しの変更は試行と承認を経るまで[比較案](#どの成果に公開の呼び出しが必要か)として扱います。
ローカル名に一律の接頭辞を付けたり、外部スキルに別名を付けたりすると、利用者が別の命名体系も覚えることになります。

たとえば [`base`](../skills/profiles/base.json) はすでに `mattpocock/skills` の `code-review` を提供しています。
これは規約と仕様に照らす軽いレビューです。ローカルの
[`change-review`](../skills/local/change-review/SKILL.md) は重大な欠陥を探し、
名前を指定した場合とデリバリー全体の依頼でだけ動きます。

`task-triage` を明示して現在のプロジェクトの次の作業を尋ねた場合を考えます。

| 入力 | 呼び出し元ができること |
| --- | --- |
| ユーザーが GitHub を指定した、または委任元が GitHub リポジトリを確定済み | 指定されたプロバイダーと確定済みのリポジトリを引き継ぎ、issue を読む前に作業ツリーの情報と照合します。 |
| どちらも指定がなく、作業ツリーから GitHub の対象が一つだけ確認できる | 対象を示して許可された読み取りを進めます。推薦を返し、issue は変更しません。 |
| 対象を特定できない、または候補が複数残る | 接続前に足りないプロバイダー名やプロジェクト名を尋ねるか、どの候補を選ぶか確認します。 |
| 依頼、委任された対象、リポジトリの情報が食い違う | 停止して相違を報告します。他のプロバイダーに切り替えたり承認を流用したりしません。対象が指定されても[プロバイダー固有の確認](../skills/local/azure-devops-common/references/context.md#repository-resolution)は必要です。 |

### どのような利用が許されるか

- **明示指定のみ**。GitHub のリモートが見つかっても、`task-triage` の呼び出しにはユーザーによる名前の指定が必要です。
- **エージェントが選択可能**。先ほどのテストの例では、コマンドが不明なときにタスクの範囲で `repo-execution-context` を選べます。
- **委任**。明示的な公開依頼を受けた `pr-publish` は、元の依頼、正確なブランチとベース、特定したリポジトリ、公開 SHA、既存 PR の検索結果、取得済みの承認を渡して `pr-create` を呼べます。作成側に push は許されません。
- **参照専用**。優先順位を付けるスキルは [`triage-common`](../skills/local/triage-common/SKILL.md) の規則を読みます。直接は呼び出せません。規則を読むだけで操作の権限は得られません。

### スキルと一緒に何が必要か

公開の例を両方向からたどります。公開側は検証済みの PR を得るために作成を**呼び出します**。
作成側は[デリバリーの画像規則](../skills/local/github-common/references/task-delivery.md#verification-screenshots)を**参照**しますが、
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

- 移動だけなら名前、呼び出し制限、呼び出し元、規則や補助ツールへの相対パス、プロファイル単独・併用時の解決結果を保ちます。
  ユーザー用・プロジェクト用の新規・既存インストールでリンクとコピーの更新を確認し、エクスポート後の参照と必要な外部スキルも確認します。
- 権限を定めるファイルは移動先でも[レビュー対象](../REVIEW.md#what-failure-looks-like)に含めます。
  レビュー担当の選択を確認し、部分成功を含む同じ入力で再現します。未確認の挙動は分けて報告します。
- パスの切り替え前に、既存の利用者向けに更新方法と復旧方法を示します。
  再開時は記録した対象に対する書き込みを先に照合し、一致する証拠だけを再利用します。
  HEAD やローカルの入力が変わって古くなった検証はやり直します。
  レビュー手順を戻すときは呼び出し元と共通のガイドを一緒に前の版に戻します。
  進捗記録を保ち、実際の入力を再確認してから作業を続けます。

## どの成果に公開の呼び出しが必要か

[選択したプロファイル](testing.md#look-up-a-call)と
[ローカルの責務](#ローカルの責務)の利用条件を確認します。この開発版では起票に `task-create`、推薦に
`task-triage`、仕様1件のレビューには `task-spec-review`、着手には `task-start` を使います。PR 作成には `pr-create` を使います。

### 成果を依頼するか、手順を明示するか

どちらのホストでも「GitHub の `example/demo` で次の issue を推薦して。推薦まで」と頼むと、
直接調べる場合があります。明示指定が必要な推薦スキルは起動しません。その手順を使うには依頼の先頭に
下表の名前を付けます。「スキルで公開済みの `topic/7` から `release` への PR を作って」なら、
承認済みの Publish が Create に委任した場合を除き、[名前の指定を待ちます](#pr-作成で指定された手段を守る545)。

| 依頼と対象 | Codex | Claude Code |
| --- | --- | --- |
| GitHub で次の issue を推薦 | `$task-triage GitHub` | `/task-triage GitHub` |
| Azure DevOps で次の Work Item を推薦 | `$task-triage Azure DevOps` | `/task-triage Azure DevOps` |
| GitHub の PR 作成だけ | `$pr-create GitHub` | `/pr-create GitHub` |
| GitHub の PR 公開 | `$pr-publish GitHub` | `/pr-publish GitHub` |
| Azure DevOps の PR 作成だけ | `$pr-create Azure DevOps` | `/pr-create Azure DevOps` |
| Azure DevOps の PR 公開 | `$pr-publish Azure DevOps` | `/pr-publish Azure DevOps` |

各呼び出しに依頼内容と正確な対象を添え、操作前に[対象を確認](#名前と対象をどう選ぶか)します。
番号だけではサービスを区別できません。委任された対象を保ち、PR では両側のリポジトリと ref を引き継ぎます。
GitHub はホストと所有者、Azure は組織・プロジェクト・リポジトリを照合します。
指定したサービス、必要な機能やアクセス権が使えない場合、途中結果を保ち、不足を報告してその経路を止めます。
再開時は前提条件と元の対象を再確認してから過去の操作を照合します。
対象のすり替え、委任時の権限拡大、導入済みの同名スキルでの代替はできません。

- **推薦**では比較から報告までの手順を `triage-common` で一元管理し、依存関係は各サービスの手順で確認します。
  明示指定を受けて未完了の項目を比較し、除外理由を残し、並行できる組を推薦します。
  編集、作業ツリーの準備、着手はしません。GitHub のブロッカーと子 issue は
  リポジトリまで区別し、Azure の先行項目と子項目はプロジェクト固有の完了条件で判定します。
  別のスキルでは代替できません。
- **後片付け**は #598 で `worktree-cleanup` に統一しました。公開した PR の両リポジトリ、両 ref、
  版と作業ツリーを照合し、サービス別にマージを確認します。一覧と事前確認では削除しません。
  委任中に中断したら停止し、残りは単独で調査し直し、新たに確認を得ます。
- **PR 公開**は #596 で `pr-publish` に統一しました。共通手順で検証、必要な commit、push、作成を順に行います。
  対象の照合と結果の確認は選択したサービスの `references/pr-publish.md` を使います。
  サービスが不明、または必要な資料がない場合は停止します。旧名は使えません。
- **PR 作成**は #594 で `pr-create` に統一しました。[#553](../setup/test/fixtures/pr-planning.md#compare-public-calls-553)
  では選択精度の改善は確認できませんでした。利用者が覚える名前と、作成・再利用・停止の判断を一つにするための変更です。
  サービスの操作は [GitHub](../skills/local/github-common/references/pr-create.md) と
  [Azure DevOps](../skills/local/azure-devops-common/references/pr-create.md) に分けます。
  委任で両リポジトリ・両 ref・公開 SHA・既存 PR の検索結果のいずれかが欠ける場合は照会前に止まります。
  明示指定か、対応する承認済み Publish からの委任が必要です。再開時も[指定された手段](#pr-作成で指定された手段を守る545)を保ちます。
  `topic/7` から `release` なら公開済みの head と開いている PR を確認します。
  GitHub はフォーク元と作業側を識別します。Azure は PR の結果とは別に、承認済みの Work Item の
  関連付けを1件ずつ確認します。再利用時は以前の操作を照合し、承認済みで不足する分だけを追加します。
  失敗や結果不明なら停止し、未試行分と区別します。Work Item の状態は変えません。
  未公開なら停止し、コミット、push、レビュー依頼はしません。応答が失われたら同じ対象と head の完全な SHA で
  元の操作を照合し、証拠が足りなければ不明と報告します。検索結果が空でも書き込みは繰り返しません。

  [#557 の再現試験](../setup/test/fixtures/pr-planning.md#azure-link-recovery-557)ではタイムアウト後に
  PR 41 と関連付け 91 を確認できました。92 も送信済みなので照合できるまで結果不明とします。
  PR 42 の受領記録は根拠になりません。

### 仕様1件のレビュー

この開発版では [`task-spec-review`](../skills/local/task-spec-review/SKILL.md) を明示して、
仕様の妥当性と今すぐ着手できるかを別々に判定します。依存先が再開すれば項目の版が同じでも
着手を保留します。順位付け、PR 差分のレビュー、投稿、実装はしません。
自由依頼や委任だけでは起動せず、対象が不明な場合や矛盾がある場合は停止します。

旧名の維持や説明だけの改善は移行を省けますが、サービスごとに名前を変える必要が残ります。
名前だけを統合しても判定の二重管理は解消しません。#582 では切替時の呼び名と判断手順を統一し、
[GitHub](../skills/local/github-common/references/review.md) と
[Azure DevOps](../skills/local/azure-devops-common/references/review.md) で照会手順を分けます。
#556 では発見しやすさの向上を確認できませんでした。実環境への展開は別の判断です。

### 一つの Start で依頼の範囲を守る

どちらのサービスでも [task-start](../skills/local/task-start/SKILL.md) を使います。
自然文の依頼からも選べます。従来の2つの名前ではサービスごとに呼び分けが必要で、
共通の別名を付けるだけでは停止条件の二重管理が残ります。#587 では判断を共通化し、
照会は選択した [GitHub](../skills/local/github-common/references/start.md) または
[Azure DevOps](../skills/local/azure-devops-common/references/start.md) の資料に従います。
選択率が上がることは前提にせず、公開の許可も追加しません。
中断後は同じ作業場所で応答待ちだった場合も、サービスへの照会前に Git の接続先を再確認します。
進行中の依頼を狭めただけなら有効な応答を引き継ぎます。

「GitHub の issue 7 は着手可能？ 作業場所は変更しないで」と頼めます。同じ Start で作業場所の準備だけなら
セットアップ前、セットアップと基準検査までなら編集前で止まります。Work Item も同様です。
直接の Start は途中で止める指定がなければ実装まで含みます。Delivery 経由なら先に担当へ引き渡し、認識合わせと設計確認を行います。
`task-readiness` や `task-prepare` は別途導入されていません。

### 起票前の確認を共通化する

[task-create](../skills/local/task-create/SKILL.md) は自然文からも選べます。
#590 で分割、プレビュー、確認の手順を共通化しました。先の比較では旧名でも
共通名でも同様に見つかりました。共通名ならリポジトリを替えても同じ名前で依頼できます。

[GitHub](../skills/local/github-common/references/create.md) はフォームの既定値を使い、
同程度に適合する候補があれば選択を求めます。本文には番号を、子や依存の登録には
データベース ID を使います。[Azure DevOps](../skills/local/azure-devops-common/references/create.md)
は Work Item の型と関係名を別々に確認します。いずれも全項目、順序、関係を提示して
明示確認を待ちます。変更時は再確認し、中断時は作業場所と結果不明の処理を照合します。
成功済みの作成は繰り返さず、未登録の関係を報告します。

### PR の評価

[pr-review](../skills/local/pr-review/SKILL.md) は明示指定だけで使います。
#592 でサービス間の呼び分けと評価基準の二重管理をなくしました。
旧比較では従来の説明が最も多く選ばれ、発見率の改善は確認できていません。
現在のリポジトリの ID、URL、または現在のブランチから PR を特定します。
[GitHub](../skills/local/github-common/references/pr-review.md) の Issue と CI、
[Azure DevOps](../skills/local/azure-devops-common/references/pr-review.md) の
Work Item とポリシーをそれぞれ照合します。指摘と判定を手元に返し、
投稿、投票、レビュー依頼、ブランチ切替は行いません。

### Delivery と後片付けの比較結果

[#556](../setup/test/fixtures/public-calls/README.md#observations) は7組を同時に比較しました。
明示指定はすべて一致し、自由依頼で旧名と説明だけの改善の両方を上回った共通名はありません。
その後、次の2組も共通名に移行しました。

| 旧名 | 現在の入口 | 維持する条件 |
| --- | --- | --- |
| `github-issue-delivery`, `azure-devops-work-item-delivery` | `task-delivery` (#602) | 指定した項目の全工程を明示依頼。GitHub のみ Codex サイクルの要否を判断。Azure は PR 完了と Work Item の状態を別々に確認。 |
| `github-worktree-cleanup`, `azure-devops-worktree-cleanup` | `worktree-cleanup` (#598) | 事前確認だけでは削除しない。削除には各サービスのマージの証拠と対象ごとの承認が必要。 |

### GitHub で公開と両方のレビュー依頼をまとめる

Codex では `$github-pr-publish-and-ai-review-request`、Claude Code では
`/github-pr-publish-and-ai-review-request` と明示します。公開を検証してから Copilot と Codex を別々に追跡します。
[#553 の分割案](../setup/test/fixtures/pr-planning.md#github-publication-and-review-requests)では
Claude Code が PR 41 の Codex 受領確認前に PR 42 の公開を試みました。分割しても停止条件と受領記録を
対象ごとに確実に引き継げるまでは一括指定を残します。

対象が一つなら、`pr-publish` に続けて `github-pr-review-request` で両方に依頼するよう、
利用者が二つのスキルを明示できます。公開時に確認した GitHub の両リポジトリと ref、PR、
head の完全な SHA を後者に渡し、書き込み前に再照合します。公開済みならレビュー依頼の明示指定から
始められます。例えば、Copilot への依頼が確認済みで Codex への依頼が未実行と確かめられた場合は、
元の承認範囲で Codex への依頼だけを進めます。計画だけでは権限は増えません。

[#600 の比較](../setup/test/fixtures/pr-planning.md#composing-from-a-verified-publication)では、
一括指定の入口とその名前への参照を両方外すと、両ホストが二つの手順を組み合わせて計画できました。
入口だけを外すと Claude Code は利用できない名前を案内しました。個別の判断が正しくても、
中断をまたいで最初の PR の履歴を引き継げるかは別途確認が必要です。

### レビューで引き継げる結果は何か（#608）

依頼の受領を確認した時点で、レビュー自体はまだ続いていることがあります。
どこで止まり、誰が再開を判断するかが異なるため、GitHub の4つの入口を残すことを推奨します。
現行の権限は変えません。

| 目的と入口 | 入力・権限・操作 | 結果と停止条件 |
| --- | --- | --- |
| [`github-pr-review-request`](../skills/local/github-pr-review-request/SKILL.md) で相手を選んで依頼する | スキル名の明示指定か下記の一括依頼・サイクルからの委譲で、開いている PR と依頼先を特定します。曖昧なら確認します。Copilot の指定、Codex へのコメント投稿、両方ならこの順に実行します。 | Copilot は依頼先一覧、Codex は投稿したコメントへの反応で受領を個別に確認します。失敗・不明・未実行も報告し、指摘の収集前に止まります。 |
| [`github-pr-publish-and-ai-review-request`](../skills/local/github-pr-publish-and-ai-review-request/SKILL.md) で公開と両方への依頼をまとめる | 手順名を明示します。対象は指定順で、省略時は現在の worktree です。検証・必要なコミット・通常の push・PR 作成か再利用を `pr-publish` に任せます。PR を再確認して両方に依頼します。 | 複数対象の再開を管理する手順として残します。対象ごとに公開と両方の依頼結果を返し、一部成功・不明・受領未確認なら次の対象を待たせます。指摘には対応しません。 |
| [`github-pr-ai-review-followup`](../skills/local/github-pr-ai-review-followup/SKILL.md) で既存の指摘に対応する | PR の最新の Copilot または Codex の指摘を確認します。サイクルからの委譲では検証済みの指摘だけに絞ります。説明だけなら編集も投稿もせず、修正の依頼ならローカルで直して検証します。 | Prepare は単独でも使えるように残します。判断・根拠・返信案を返し、公開は呼び出し元に任せます。Writeback は操作ごとに権限が必要です。返信だけならスレッドを開いたままにし、明確に決着した承認範囲内のものだけ解決します。 |
| [`github-pr-codex-review-cycle`](../skills/local/github-pr-codex-review-cycle/SKILL.md) で Codex の1ラウンドを完了する | 明示指定ではブランチの公開から扱えます。GitHub の Delivery では公開検証後に選定した回を委譲します。より厳しい制約に従い、Codex への依頼・結果待ち、Prepare の委譲、検証済み修正のコミット・push、返信と決着した項目の解決の委譲までが承認範囲です。 | この順序を守る手順を残します。最後にスレッドを確認し、レビュー対象と公開後の head、残件を返します。証拠不足や判断の対立があれば止まります。マージや次のラウンド開始は行いません。 |

**工程を分けた場合、呼び出し元が次の責任を引き継ぎます。**

1. **依頼と結果収集**　中断後も両リポジトリと ref、PR、head の完全な SHA、依頼先ごとの履歴を引き継ぎます。
   両方への初回依頼では、片方が失敗しても通常は同じ PR のもう一方を試します。
   再開時は先に記録を照合し、成功・結果不明の操作を繰り返しません。失敗した依頼の再試行には明示指定が必要です。
   投稿済みで受領未確認のコメントの復旧や差し替えは [Codex の手順](../skills/local/github-pr-review-request/references/codex.md)が扱います。
   時間切れ後に待ち続けるか再試行するかは利用者が決めます。
   [Copilot の代替手順](../skills/local/github-pr-review-request/references/copilot.md)には、最初の依頼が未送信だった証拠が必要です。
   結果収集は単独で必要な呼び出し元が現れるまでサイクルに残します。
   bot、依頼後の出力、対象 SHA を確認し、レビュー・コメント・スレッドの ID を結び付けます。
   反応だけの場合や別 SHA の結果では先へ進めません。Copilot に同等の完了待ちはありません。
2. **評価・修正・公開**　[ローカルとホスト共通の分類](../skills/local/delivery-common/references/local-review.md#triage-classes)を再利用します。
   マージベースで影響を確認し、同じ影響の既存不具合と軽微な指摘は原則保留します。
   重大な不具合は直すか利用者に判断を求めます。Delivery では調整役が対応方針を確定します。
   修正と検証は Prepare にまとめます。修正を根拠に返信・解決する前に検証結果を修正に結び付け、リモートの PR の head を確認します。
3. **返信と解決**　Writeback の中で各操作を分け、head とスレッドを再確認します。判断の前提が変われば Prepare に戻します。
   返信成功後に解決が失敗したら、返信は残し、解決だけ再検討します。結果不明の書き込みは照合まで保留します。
4. **次のラウンドの判断**　[GitHub の Delivery](../skills/local/github-common/references/task-delivery.md) は修正後にローカルレビューへ戻り、
   差分が重大か不明ならホスト側の Codex に再依頼するかを再判定します。省略には公開差分を網羅するローカルの Codex の検証済みレビューが必要で、毎回依頼する規則があれば省略できません。
   ホストでのレビュー後に重大な差分がなければ、ローカルの対応で足りる理由を記録します。これまで毎回省略した場合は head が変わるたびに再判定します。
   実際にホストの結果が出た回だけを数えます。残件があるまま[リスク区分か利用者の上限](../skills/local/delivery-common/references/risk-tier.md#tier-procedure)に達したら延長の承認を待ちます。
   Azure DevOps はローカルの評価を共有しますが、このホスト側のサイクルはありません。4件とも人間への依頼や人間の指摘の処理は対象外です。

[2件の PR の模擬試験](../setup/test/fixtures/pr-planning.md#replay-interrupted-review-work-608)では、履歴と順序を守ると両経路で必要な時点に止まりました。
分割時は呼び出し元がその制御を担いました。エージェントが自力で引き継げるか、ホストが失った応答を復元できるかは未確認です。
一括依頼の廃止や新たな入口の公開を支持する結果は得られていません。

[PR レビューの流れ](pr-review-lifecycle.ja.md)では、この4件と両サービスでの人間の指摘を比較し、
返信後に異議が届く場合を模擬試験で確かめます。

### common から結果を探す

`common` は共有範囲を示します。操作は呼び出し元が担います。

| 欲しい結果 | 入口と参照先 |
| --- | --- |
| 公開済み PR に対する Codex の1回分の結果 | GitHub の `task-delivery` が [github-common の手順](../skills/local/github-common/references/task-delivery.md)で依頼要否を判断し、必要なら上記サイクルに委譲します。記録上の呼び出し箇所はガイド内にあります。ガイド自体は直接起動できません。 |
| Azure の正しい対象で PR を評価 | `pr-review` を明示指定します。内部の [azure-devops-common](../skills/local/azure-devops-common/references/context.md) で対象を特定し、[PR の根拠](../skills/local/azure-devops-common/references/pr-review.md)を集めます。 |
| 着手できる項目の順位 | `task-triage` を明示指定します。選んだサービスの根拠に、内部の [triage-common](../skills/local/triage-common/SKILL.md) の着手・順位規則を適用します。 |
| 必要なレビューだけを知る | [delivery-common](../skills/local/delivery-common/SKILL.md) の読み取り専用の相談で判定を返します。デリバリーの進行やレビュアー起動には進みません。 |

### 見送った二つの名前

[名前の照合](testing.md#look-up-a-call)では現行のローカル61件と外部53組に以下の候補との
衝突はありませんでした。個別に追加したスキルや外部の呼び出し元は未確認です。

- `task-review` は短くても何をレビューするか曖昧です。`task-spec-review` を維持します。
  切り替えるなら両サービスのプロファイル、ガイド、明示指定例を同時に更新し、仕様1件の読み取り専用と委譲不可を確認します。
- `pr-review-request` は Azure でも使えるように見えます。`github-pr-review-request` を維持します。
  切り替えるなら GitHub のプロファイル、一括依頼、サイクル、Delivery のトリガー参照も更新し、依頼先別の受領、Azure の対象拒否、再開時の重複防止を検証します。

どちらも以下の承認と復旧手順に従います。誤選択時は列挙した利用側を旧名と一緒に戻します。

### 公開名を変える前に

候補ごとに代替案、利用側への影響、[比較結果](testing.md#compare-public-calls)を記録します。
変更ごとに実装前の明示承認を得て、統合と実環境への配布にも別途承認を得ます。
共通の振り分け機構や恒久的な別名は前提にしません。

1. 呼び出し元、指示、テスト、プロファイル、例を一緒に更新する計画を立てます。
   同時に移れない場合、変更の延期と、元の制限のまま一時的に旧名を残す案を比較します。
   併存中は両方の呼び出しを試します。旧名から広い手順への読み替えは行いません。
2. 旧名を廃止できるのは、利用先を確認し、現役の呼び出し元を移行し、進行中の利用を解決し、
   両ホストで更新と切り戻しを確認して廃止の承認を得た後です。互換性が不明なら旧経路を保ちます。
3. 誤選択、停止条件の緩み、意図しない配布があれば展開を止めます。
   パッケージ、プロファイル、呼び出し元をそろえて戻し、リンクとコピーを更新します。
   両ホストに不要な項目が残っていないか確認し、[証拠を照合して再開](#スキルを移動する前に)します。
   名前を戻しても実行済みの書き込みは取り消されません。

## トリアージのどの判断を共有できるか

[GitHub](../skills/local/github-common/references/triage.md) と
[Azure DevOps](../skills/local/azure-devops-common/references/triage.md) は
[推薦手順](../skills/local/triage-common/references/recommendation.md)を共有します。
各サービスの照会資料には対象の確認方法、照会、結果の解釈、報告形式を残します。
[手順の共有と名前の統合](testing.md#compare-triage-providers)は別々に判断します。
Review と Start も[着手可否](../skills/local/triage-common/references/readiness.md)を参照しますが、
トリアージは呼び出しません。推薦の手順を選べるのはユーザーが名前を明示したときだけです。
`triage-common` は内部参照に留めます。

| 共通の判断 | GitHub の証拠 | Azure DevOps の証拠 |
| --- | --- | --- |
| 操作の前に[順位付けの観点](../skills/local/triage-common/references/lenses.md)を確認。主要機能を優先する `deliver`（既定）か、重大度と回帰を優先する `stabilize` を選択。不明な値なら停止。 | ホスト、所有者、現在のリポジトリ、既定ブランチを確認。以降の照会先を固定。 | 組織、プロジェクト、リポジトリ、リモートと既定値を含む[前提条件](../skills/local/azure-devops-common/references/context.md)を確認。 |
| ブランチ、未コミットの変更、全作業ツリーを調べ、候補、依存、進行中の作業、取得漏れを把握。 | 未完了の issue と PR、一覧の上限、全ページのブロッカーと子。外部の依存先もリポジトリと番号で区別。 | プロジェクトのクエリと項目、先行・親子関係、PR リンク、全ページの進行中 PR。絞り込み前の件数が 1,000 以上か確認不能なら結果は暫定。 |
| リポジトリの方針と一覧から始め、[詳細を読む範囲](../skills/local/triage-common/references/detail-reads.md)が安定するまで拡張。順位が変わればブロッカーも再評価。 | 本文、コメント、本文の依存先、変更範囲。ブロッカー API が失敗しても子の情報を残し、本文を使って不足を明示。 | 種別ごとのフィールド、全ページのコメント、本文の依存先、変更範囲。コメント未読でも詳細確認の対象に残す。 |
| 本文とサービス上の依存先を合わせ、不一致を示して順位付け前に分類。親、作業中・重複、依存待ち、未解決、対象外を区別。 | 不足する状態を取得。同番号のローカル issue が完了しても外部の依存先が未完了なら待つ。 | リンク先のプロジェクトと固有の完了状態を確認。状態不明なら依存解消と扱わない。 |
| 着手可能なものだけを順位付け。根拠が曖昧なら先に質問。観点が変えるのは順位だけ。 | ラベル、マイルストーン、本文から主要機能、重大度、優先度、リリースへの影響を読む。 | タグ、イテレーション、親 Epic・Feature、重大度・優先度のフィールド、説明から同じ情報を読む。 |
| 今回の候補を全件表示。依存、共有資源、PR、既定ブランチからの差分と未コミット変更を照合し、[並行できる組](../skills/local/triage-common/references/parallel-work.md)を検証。 | 関連しそうな PR を照合し、取得したファイル数を `changedFiles` と比較。 | 必要なら PR の説明全文で照合。両側の正確な参照先を各リポジトリで確認し、現在の ID とローカルの ID が一致して履歴検査を通った場合のみ差分を取得。 |

件数と不足、ブランチと作業ツリー、観点と根拠、除外、詳細確認と一覧のみの区別、順位と理由、
重複、未確認項目、並行できる組、次の候補を報告します。パスだけが未確認なら並行の保証を控え、
同じ作業か判別できなければ項目自体を未解決とします。最後は次の1件か該当なしの理由を返します。
提案した各サービスの Start コマンドは実行しません。

初回も再開時も、まずローカルの情報で[対象を確認](#名前と対象をどう選ぶか)します。
候補が複数ある場合は接続前に質問し、矛盾があれば停止します。対象が一つに決まったら
「GitHub の github.com/example/demo を確認します」のように一行で伝えます。
Azure DevOps では組織、プロジェクト、リポジトリを示します。追加の確認を求めず、
この通知の後に初めて接続し、アクセスと対象を確認します。
中断や拒否があれば照会を止め、取得済みの情報と不足を伝えます。
別のスキルでの代替、導入、ログイン、比較用の fetch、編集、外部への書き込み、着手はしません。
再開時は同じ版でも一覧、外部の依存先を含むリンクと状態、PR、作業ツリーのコミット済み・未コミットの変更を再確認します。
たとえば #7 に #9 への依存が増えれば、#7 の版が変わらなくても #9 の完了まで #7 を候補から外します。
範囲が変われば対象と呼び出し条件を再確認し、引き続き有効な証拠だけを再利用します。承認は転用しません。

### プロバイダー分離の試行で分かったこと

共通ガイドを維持し、今回試した実行手順への移行は見送ります。
並行作業の報告規則は既存のガイド1箇所から両方に配布できました。
一方、試作で GitHub の下書き PR を区別するには、共通の除外結果にも変更が必要で、
保守の採用条件を満たしませんでした。

4案とも推薦した項目は同じでした。試作2案では必要な照会をすべて行い、中断時に停止した例が
増えました。停止の指示も明確になったため、分離だけの効果かは分かりません。
この試行では名前の統合を保留しました。確認済みの対象を切り替える呼び方を尋ねた場合、
共通名では名前の書き換えが1回減りましたが、共通名の試行1件で応答形式の補正が必要でした。
この試行では依存先が変化した後の再開を検証できませんでした。
[比較結果と復旧の検証](../setup/test/fixtures/task-triage/README.md#comparing-provider-designs-570)を参照してください。

### task-triage に移行するには

[Markdown 版の試行](../setup/test/fixtures/task-triage/README.md#triage-migration-575)から、
手順と名前を分けて判断します。

- **当時の試行で共通化を保留した理由**。案 3 は保守の条件を満たしましたが、初回に操作の検査を
  通過したのは 4 件中 2 件で、説明だけを改善した案は 3 件でした。対象と宣言方法を
  依頼文で補うと改善しました。現在は初回と再開の手順を明文化し、
  有効性を確認できない情報を再取得します。
- **開発版の一括切替**。案4は両ホストでサービスを切り替えるときに名前の変更を省けました。
  初回の失敗があり、発見しやすさの向上や完全な再開は確認できていません。
  この版では呼び出し名を統一し、実環境への展開判断を分けます。

| 廃止する名前 | Codex の置換例 | Claude Code の置換例 |
| --- | --- | --- |
| `github-pr-create` | `$pr-create GitHub` | `/pr-create GitHub` |
| `github-issue-delivery` | `$task-delivery GitHub issue 12` | `/task-delivery GitHub issue 12` |
| `azure-devops-work-item-delivery` | `$task-delivery Azure DevOps Work Item 123` | `/task-delivery Azure DevOps Work Item 123` |
| `github-worktree-cleanup` | `$worktree-cleanup GitHub` | `/worktree-cleanup GitHub` |
| `azure-devops-worktree-cleanup` | `$worktree-cleanup Azure DevOps` | `/worktree-cleanup Azure DevOps` |
| `github-pr-publish` | `$pr-publish GitHub` | `/pr-publish GitHub` |
| `azure-devops-pr-create` | `$pr-create Azure DevOps` | `/pr-create Azure DevOps` |
| `azure-devops-pr-publish` | `$pr-publish Azure DevOps` | `/pr-publish Azure DevOps` |
| `github-pr-review` | `$pr-review GitHub PR 41` | `/pr-review GitHub PR 41` |
| `azure-devops-pr-review` | `$pr-review Azure DevOps PR 41` | `/pr-review Azure DevOps PR 41` |
| `github-issue-create` | `$task-create GitHub example/demo` | `/task-create GitHub example/demo` |
| `azure-devops-work-item-create` | `$task-create Azure DevOps example/demo/export` | `/task-create Azure DevOps example/demo/export` |
| `github-issue-triage` | `$task-triage GitHub github.com/example/demo` | `/task-triage GitHub github.com/example/demo` |
| `azure-devops-work-item-triage` | `$task-triage Azure DevOps example/demo/export` | `/task-triage Azure DevOps example/demo/export` |
| `github-issue-review` | `$task-spec-review GitHub issue #7` | `/task-spec-review GitHub issue #7` |
| `azure-devops-work-item-review` | `$task-spec-review Azure DevOps Work Item 7` | `/task-spec-review Azure DevOps Work Item 7` |
| `github-issue-start` | `$task-start GitHub issue #7` | `/task-start GitHub issue #7` |
| `azure-devops-work-item-start` | `$task-start Azure DevOps Work Item 7` | `/task-start Azure DevOps Work Item 7` |

各入口は選択したサービスの内部パッケージから各用途の資料だけを読みます。
推薦時に Review は起動しません。両資料を直接リンクすると export が未選択のサービスまで
依存先として含めるため、カタログで選択済みのパッケージ名を確認します。
別名や自動転送はありません。移行できない呼び出し元が判明したら支障を報告し、
例外の提案には対象と廃止条件を明記します。

明示したスキルが読み込めない場合にも適用できるよう、Codex と Claude Code の
管理対象ルールに停止条件を置きます。どのスキルでも明示指定したものが利用できなければ、
その依頼を止めて理由を説明します。作業の提案・実行、別名への切替、通常依頼としての
続行には新しい利用者の指示が必要です。自動選択一覧にないスキルでも明示指定で
読み込める場合があります。貼り付けた本文に権限は与えず、自由依頼と Gemini は変更しません。

1. **ソースを変える前に停止・照合**。旧名で進行中の依頼を完了または停止します。
   既知の参照は両プロファイル、GitHub 評価、利用例、テスト、要注意パスです。
   外部のスクリプト、プロンプト、別の導入先は未確認です。両ホストの user、project、
   名前付き環境、同期先で旧名と新名のディレクトリと宣言名、配布元、親の実体を確認します。
   大文字小文字違いや別名で同じ実体に届く経路も照合します。管理リンクは所定の同名ソースを、
   コピーは通常ファイルの marker、元パス、内容を照合します。破損リンク、古い残存物、
   無関係な同名項目、編集差分や所有元の不明点があれば変更せず停止します。
   通常の setup は既存の新名を置き換えたり、編集済みの旧名を残したりします。
2. **退避と切替**。配布元、プロファイル、呼び出し元、ルール、リンク情報、各ホストのコピーと
   ローカル編集を別に保存し、一覧と内容を検証します。競合が解消するまで進めません。
   配布元のパスを固定し、旧ソースを残して各入口、照会資料、プロファイルを用意します。
   各サービスの共通資料や既存の `task-triage` はパッケージごと置換し、古いコピーの残存を調べます。
   [ホストのルール](skills-profiles.ja.md#バンドルの構成)と呼び出し元を一緒に切り替えます。両ホストを再構築し、新しいセッションで
   ルールの読み込みを確認します。同期データ、両カタログ、コピー、新規
   export を照合してから旧ソースを退役します。中断時は利用を止めたまま状態を確認します。
3. **復旧**。上書きせず、同じ場所に旧パッケージを丸ごと戻します。
   #579 より前ならサービス別の推薦と Review、#579 から #582 の間なら元の `task-triage` と
   `references/triage.md` を含む Review を復元します。Azure の共通資料も旧版に戻し、
   #582 より前の復旧では GitHub の内部パッケージと共通レビューが残っていないことを確認します。
   #587 直前の `520e0d052903` に戻すなら共通の推薦・レビューと元の内部資料を維持します。
   サービス別の Start、Delivery、GitHub の起票、推薦の資料を戻し、
   `task-start` と新しい `references/start.md` の残存がないことを確認します。
   #602 直前の `ddf307e2bd74` に戻す場合は、対象の旧 Delivery、サービス別手順とスクリプト、
   プロファイル、Start、Publish、GitHub サイクル、base の設計確認・レビュー・任意手順を
   まとめて復元します。`task-delivery` がないことを確認し、再開前に既存の書き込みを照合します。
   #598 直前の `c6b340ca0aa8` に戻す場合は、対象の旧入口、Delivery、サービス別資料、
   共通手順とプロファイルをまとめて復元します。`worktree-cleanup` がないことを確認し、
   すでに停止・削除した対象を照合して、実行済みの操作を繰り返さないでください。
   #596 直前の `dddad31b9d1a` に戻す場合は、旧 Publish、呼び出し元、共通手順、
   サービス別パッケージ、`pr-create` とプロファイルをまとめて復元し、`pr-publish` の検出がないことを確認します。
   再開前に push と PR の結果を照合し、復元のために再実行しません。
   #594 直前の `af6b67f83279` に戻すなら、対象サービスの旧 PR 作成、Publish、共通パッケージと
   プロファイルを一緒に復元します。共通の `pr-create` と `references/pr-create.md` は残さず、
   GitHub の画像用スクリプトは旧入口の下に戻します。実行済みの作成や関連付けは再送しません。
   #592 直前の `041a601b7c4a` に戻すなら、旧 PR レビューと内部パッケージを復元し、
   `pr-review` と `references/pr-review.md` が残っていないことを確かめます。
   #590 直前の `d242e1fd9f93` なら共通の Start は残し、対象サービスの旧起票手順、
   Delivery と内部資料を復元します。`task-create` と `references/create.md` の残存を確認し、
   作成済みの項目はそのままにします。
   旧プロファイル、ルールと呼び出し元を戻し、両ホストを再構築します。読み込まれたルールと
   新規 export を退避内容と照合してから新入口を退役します。
   退避を保全し、不足するローカル編集だけを空いた先へ戻します。新しい編集と競合したら
   停止します。旧依頼を自動再開せず、改めて指定された対象を再確認します。

## 6つの役割の仮説を検討する

[ローカルの責務](#ローカルの責務)では、保守時にどの判断を一緒に見直すかで
各項目の主な役割を一つ選びました（#609）。兼務は右欄に残します。
配置を検討するための仮説です。フォルダーから呼び出し権限は得られず、
インストール対象は[プロファイル](skills-profiles.ja.md)が決めます。

| 主な役割（件数） | 判断の目安と境界 |
| --- | --- |
| Workflow（12） | 順序や再開の判断を手放すと何が失われるか。公開はそれ自体が成果でも、push の検証から PR 作成までの順序を守ります。 |
| Capability（21） | 呼び出し元が単独で使える結果は何か。レビュー依頼では PR の照合や受領確認を内部操作にします。指摘対応は Prepare だけでも使え、返信と解決には個別の権限が必要です。 |
| Provider（2） | サービスごとに対象や成功をどう確かめるか。GitHub と Azure のガイドが担当します。GitHub 専用でも、次の対象を待たせる一括依頼の主な役割は Workflow です。 |
| Policy（2） | 何が必須で、いつ止まるか。従来の Core は共有範囲が広いことしか示せません。着手判断とデリバリー規則は適用範囲が異なり、後者は手順の進行も定めます。 |
| Principle（16） | 許された計画のどれを選ぶか。索引と15件の個別原則をまとめます。[索引がなくても](adr/0004-adopt-pstack-principles-through-an-index.md#dependency-policy)必須レビューは残ります。 |
| Tooling（8） | 検査や開発の仕組み自体を作成・保守・実行するか。検証スキルの作成には独自の手順があり、評価器の実行結果も単独で使えます。 |

[グループ間の参照一覧](testing.md#cross-group-references)では、記録上の呼び出し箇所と
エクスポート時の相対参照を別々に追います。`github-common` からサイクルへの記録は
委譲を定めた箇所です。逆に `principle-prove-it-works` から形式検証スキル作成への
リンクは提案先の配布に関わり、作成を始める権限は与えません。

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
推薦の入口を統合してローカル67件になりました。仕様レビュー2件を共通の入口と GitHub の内部資料に置き換えても総数は同じです。Start の統合で66件、起票の統合で65件、PR レビューの統合で64件、PR 作成の統合で63件、PR 公開の統合で62件、後片付けの統合で61件、Delivery の統合で60件、`agent-workflow` の追加（#658）で61件になります。#655 で `research` プロファイルと外部スキル11件を外し、10プロファイル、外部の組は53件になりました。GitHub と Azure DevOps は `triage-common` を共有します。
[現在の期待値](../setup/test/skills-current.mjs)は[固定した一覧](../setup/test/skills-baseline.mjs)に廃止を反映します。
`workbench` は `base`、`docs`、`browser` を含みます。

#609 の基準 `6de89a5` と調査時点 `2ed1413` では、`base` 43件、`docs` 1件、
`github` 15件、`azure-devops` 11件です。両サービスが共通の入口9件と
`triage-common` を共有し、重複を除くと60件です。[照合手順](testing.md#cross-group-references)
で確認した範囲の変更は、Azure の PR 説明文編集と画像の扱いだけです。

main の `a489177830c5` と `19fb499b4878` を比べると、ローカルスキルのディレクトリ22件に変更があり、46件は変わっていません。
全68件の名前と外部の選択は一致します。[一覧の検査](../setup/test/skills-wiring-compatibility.test.mjs)で対象と呼び出し制限を確認します。
発見できるかは別途確かめます。

### ローカルの責務

右端の理由で各責務を残し、同じ判断をする項目をまとめています。共通規則は参照として残します。
入口の変更に先立ち、着手可否を Start の残りから分ける案と、PR の計画をサービス間で統合する案を比較します。
詳しい条件は[呼び出し一覧](../setup/test/skills-current.mjs)と[各スキル](../skills/local/)で確認できます。

- **Task** は利用者の依頼と適用範囲が一致するときに選べます。**Named** は明示指定が必要です。
  **Full request** は対象を指定して手順全体を依頼します。
- **Delivery** と **delegated** は許可された呼び出し経路だけを追加します。
  [リスク区分](../skills/local/delivery-common/references/risk-tier.md#tier-procedure)と
  [任意手順の条件](../skills/local/delivery-common/references/optional-workflows.md#registry)に従います。
  **Reference** は資料としての参照です。[ホストのフラグ](../setup/test/skills-current.mjs)も別に適用します。
  たとえばデリバリーで割り当てられる3つの変更レビューも Codex では暗黙に選択できません。
- `principles` の導入時は、認識合わせ、設計、デリバリーで原則を参照します。
  デリバリーはリスク区分に応じてローカルレビュアーを選び、該当する検証手順が利用可能なら使い、
  途中のコミットには `git-commit` を使います。補助手順の有無や任意手順で必須レビューを省略できません。
- GitHub では GitHub 固有の操作を使い、Azure DevOps の各手順は
  [Azure の対象解決](../skills/local/azure-devops-common/references/context.md)と CLI 拡張を使います。
  PR 手順の承認は `delivery-common` の規則に従って引き継ぎます。
  Codex サイクルと指摘対応でスレッドの状態確認や書き戻しをするには、プロファイル外の `github:gh-address-comments` が必要です。
- 形式検証の作成・保守は `create-verification-skill` の[プロジェクト内の保管規則](../skills/local/create-verification-skill/references/project-skill-storage.md)に従います。

| ローカルの項目 | 主な役割 · 呼び出し | 呼び出し元に残すものと理由 |
| --- | --- | --- |
| `repo-execution-context`, `local-runtime-port-isolation` | Capability · Task | 作業ツリーから実行方法または競合を避ける設定を選ぶ。実行しなくてもコマンドは役立ち、ポートの競合は起動時に問題になる。 |
| `find-unknowns` | Capability · Task | 曖昧な依頼から設計前の疑問点を洗い出す。読み取り専用。Codex では明示指定が必要。 |
| `how`, `why` | Capability · Task | コードから現状をたどる調査と、記録から経緯を調べる調査。相互に利用でき、コードは変更しない。 |
| `learning-partner`, `writing-partner` | Capability · Task | 題材別の指針を使った練習と、素材に基づく構成・原稿の評価。どちらも本人の判断を引き出す。執筆支援は `docs` から導入。 |
| `shared-understanding` | Workflow · Named, delivery | 文書化された依頼の意図を設計前に確かめる。目標が未定なら `find-unknowns` か `grilling` を案内。 |
| `design-preflight-with-docs` | Workflow · Task, delivery | 設計判断を文書にも残すとき、`design-preflight` と `domain-modeling` を一度の対話にまとめる。 |
| `design-preflight` | Workflow · Named, delegated | 文書化を頼まれなくても `grilling` で変更の難しい設計判断に絞って確認できる。直前の手順かデリバリー全体から委任可能。 |
| `architect` | Capability · Task, delivery | 利用側の要件と `how`、`why`、利用可能な `codebase-design` からインターフェースを設計。実装の可否は依頼次第。 |
| `arena` | Workflow · Named, delivery | 同じ問題の独立案を比較してから統合・検証する。検証の原則を参照。デリバリーでは High の設計案のみ。 |
| `principles` | Principle · Task | 判断に合う指針を選ぶ。`codebase-design`、`domain-modeling`、`tdd` も案内。参照だけで手順は始まらない。 |
| `principle-attack-the-premise`, `principle-fix-root-causes`, `principle-encode-lessons-in-structure`, `principle-prove-it-works`, `principle-explain-the-number` | Principle · Named, reference | 順に、失敗を繰り返す前提、最初の誤り、構造による再発防止、観測による立証、測定値を扱う。構造化では検証の原則を参照。検証や計測へのリンクでも呼び出し制限を守る。 |
| `principle-build-the-lever`, `principle-experience-first`, `principle-laziness-protocol`, `principle-minimize-reader-load`, `principle-redesign-from-first-principles`, `principle-subtract-before-you-add` | Principle · Named, reference | 順に、再利用する道具、利用者の体験、変更量、読みやすさ、要件からの再設計、先に削るものを判断する。計画ごとに必要な観点を選べる。 |
| `principle-boundary-discipline`, `principle-model-the-domain`, `principle-type-system-discipline`, `principle-make-operations-idempotent` | Principle · Named, reference | 順に、検証する境界、状態の表現、誤りを防ぐ型、再試行時の収束を判断する。いずれも手順と独立に参照できる。 |
| `change-review`, `change-adversarial-review`, `change-security-review` | Capability · Named, delivery | 同じ差分でも欠陥・失敗経路・安全性は別々に判定。修正なし。報告と該当する再現には `delivery-common` を使う。Codex の後片付けでは `worktree-runtime-cleanup` のレビュープロセスの規則のみ参照。 |
| `interrogate` | Capability · Named | 設計や差分への見解の相違を編集せずに報告。利用可能な通常・反証の基準を読み、該当レビュアーの起動や実験はしない。 |
| `blast-radius` | Capability · Named, delivery | 差分の前提を隔離実験で確認。`how`、`why`、検証の原則と `delivery-common` の証拠規則を使う。修正なし。デリバリーでは High のみ。 |
| `benchmark-checklist` | Capability · Named, delivery | 数値の原則に沿って測定を評価。デリバリーでは作業者が性能の数値を示すときに適用。 |
| `evaluate-skill` | Tooling · Named, delivery | 評価ケースでスキルの版を比較。デリバリーでは Medium 以上のスキル・指示変更で動作確認。 |
| `verification-audit` | Tooling · Named | ローカルの検査と主要 CI を単発監査。履歴から被害か再発を確認できる場合に限り、機械判定できる検査を最大1件、組み込みとテストも含めて変更。残りは候補として報告。デプロイ・公開手順は読み取り専用。 |
| `worktree-build-warmup` | Tooling · Named | 新しい worktree でビルド結果を再利用する設定をプロジェクトに追加。キャッシュ設定の反映と測定はそれぞれ確認。ユーザー設定は提案まで。 |
| `create-verification-skill` | Tooling · Named | 利用者の実際の操作からプロジェクトの検証手順を作成・実行。検証契約と検証の原則を適用。実行に成功するまで草案。 |
| `maintain-verification-skill` | Tooling · Named | 同じ契約と原則で機能一覧と動作を照合。検証手順・一覧・補助ツールを修正。製品の不具合は修正せず報告。 |
| `create-formal-verification-skill` | Tooling · Named | コードの性質を一つ検証し、再検査用のスキルをプロジェクトに残す。反例は報告し、製品コードの変更には別途依頼が必要。 |
| `maintain-formal-verification-skill` | Tooling · Named | 変更後のコードで失敗を再現し、ずれがあれば検証資料とスキルだけを更新。製品の不具合は報告し、修正には別途依頼が必要。 |
| `statechart` | Tooling · Named | TLA+ モデルや Lean の証明を検査して図解。生成する TLA+ 手順は全結果にこのスキルを指定。未導入なら検査器の出力を読む。 |
| `worktree-runtime-cleanup` | Capability · Named, delegated | ブランチ削除とは別に、対象と確認した実行環境を停止して一時ファイルを片付ける。両サービスの後片付けから委任可能。Codex と Claude Code は暗黙の利用を制限。 |
| `delivery-common` | Policy · Reference | 書き込みやデリバリー開始なしにレビュー要件や証拠の再利用を相談できる。レビューと再現は実行環境の後片付け規則を参照。両サービスの担当者が各対象に同じ判断を使えるよう、検査と復旧を集約。 |
| `github-common`, `azure-devops-common` | Provider · Reference | 選んだサービスの手順で GitHub の PR や Azure の組織・プロジェクトを特定し、操作結果を検証。直接起動不可。次の操作は呼び出し元が決める。 |
| `triage-common` | Policy · Reference | 起票の計画、着手判断、推薦の規則を共有。直接起動不可。比較には `task-triage` を明示指定。 |
| `task-create` | Workflow · Task | [共通の計画手順](../skills/local/triage-common/references/task-planning.md)で分割と検証を計画し、全件を提示。各サービスの書式に従い、明示確認後に作成して関連付ける。 |
| `task-spec-review`, `pr-review` | Capability · Named | 個別の仕様と着手可否、またはマージ前の PR 差分とレビュー状況を評価。投稿も着手もせずに判定を返す。 |
| `task-triage` | Capability · Named | 未完了の項目を `triage-common` で比較し、優先順位と並行候補を推薦。着手はしない。 |
| `task-start` | Workflow · Task, delivery | 各サービスの根拠から助言、着手可否、準備だけの依頼にも実装にも対応。設定が曖昧なら `repo-execution-context` を使う。 |
| `agent-workflow` | Workflow · Named | 指定されたワークフローに共通する規則を持ち、タスクの基点の版を一つ読み込む。`delivery` は `task-delivery` と同じ確認を保ち、同じ共通規則を読む。 |
| `task-delivery` | Workflow · Full request | 指定項目の開始、文書化を伴う設計確認、レビュー、公開、承認後のマージ、確認後の後片付けの条件を保つ。復旧は `delivery-common` で共有。GitHub のみ Codex サイクルを追加。 |
| `pr-create` | Capability · Named, delegated | 直接または公開手順から、push 済みブランチの PR を作成・再利用して検証。作成側では push しない。head の特定や Work Item の関連付けは各サービスが担当。GitHub はデリバリーの画像規則を参照。 |
| `pr-publish` | Workflow · Named, delegated | 共通の公開手順で検証、必要な `git-commit`、push、PR 作成の順序を守る。デリバリーから委任でき、GitHub は下の複合手順2件からも利用可能。両サービスともここでレビューは依頼しない。 |
| `github-pr-review-request` | Capability · Named, delegated | 既存 PR に指定先のみのレビューを依頼し、依頼先別の結果を返す。下の複合手順2件から委任可能。指摘の評価には進まない。 |
| `github-pr-publish-and-ai-review-request` | Workflow · Named | 対象ごとに公開後に両レビューを依頼。一部成功を保持し、失敗時は次の対象の前で停止。指摘対応はしない。 |
| `github-pr-codex-review-cycle` | Workflow · Named, delivery | 修正や順序を守った書き戻しにはレビュー済み head が必要。公開、依頼、実際の Codex レビュー、`github-pr-ai-review-followup` を調整する。 |
| `github-pr-ai-review-followup` | Capability · Task, delegated | 既存の指摘の判断と修正を準備。`delivery-common` の分類・証拠規則に従い、返信・解決のプレビューと承認後の実行を分ける。 |
| `worktree-cleanup` | Workflow · Task, delivery | 調査は対象一覧を返して終了できる。削除にはサービス別のマージ証拠、対象ごとの承認、`delivery-common` の検査、`worktree-runtime-cleanup` が必要。 |

### 外部の責務

選択を管理するのは[プロファイル](../skills/profiles/)です。役割はここで想定する用途を示します。
上流の入口をそのまま使います。各組についてこのリポジトリで確認できる範囲は、ここに記したローカルからの利用と制限です。
上流側の呼び出し条件、推移的な依存関係、利用可否は未確認です。利用前に導入先の版で確認します。
選択だけでは呼び出しや書き込みは許可されません。

選択された名前に取得元間やローカルとの衝突はありません。プロバイダー名を省く場合は、両サービスで `pr-create` が重なるなどの衝突を確認します。
以下の独立したツールは依頼の成果物やサービスに合わせ、依頼の範囲で止めます。類似のツールにもそれぞれの利用条件と承認の制限が適用されます。
ホスト上の同名ツールは別途確認します。ローカルの呼び出し元は[呼び出しの記録](../setup/test/skills-baseline.mjs)で確認します。
用途が重なっても直接起動できるとは限りません。
[プロファイルで確認した用途](skills-profiles.ja.md#upstream-workflow-skill-classification)と呼び出しの記録以外は、
名前から想定した依頼の例です。Azure のクラウド操作と Azure DevOps の作業項目は別の対象です。

| 取得元 | 選択した名前 | 想定する用途と重なり |
| --- | --- | --- |
| `anthropics/skills` | `frontend-design` | UI の設計。`base` と `frontend` の両方が選ぶので1件と数える。 |
| `anthropics/skills` | `docx`, `pdf`, `pptx`, `xlsx` | 形式別に文書や表のファイルを処理。ホストに同名ツールがあれば選択された実体を確認。 |
| `github/awesome-copilot` | `git-commit` | 公開・デリバリーで必要なコミットを承認範囲内で実施。 |
| `github/awesome-copilot` | `azure-devops-cli` | CLI の利用指針。Azure 拡張やローカルのプロジェクト・対象照合は別途必要。 |
| `mattpocock/skills` | `grilling` | 提案への聞き取り。ローカルの設計確認では質問を限定。 |
| `mattpocock/skills` | `domain-modeling` | 文書化を伴う設計確認で用語を整理し、用語集や決定を記録。 |
| `mattpocock/skills` | `codebase-design` | 利用できる場合は `architect` で既存コードを基にモジュール境界を検討。 |
| `mattpocock/skills` | `handoff` | 作業内容と残件を後任向けに整理。デリバリーの再開記録は保持。 |
| `mattpocock/skills` | `code-review` | 変更をレビューして指摘を報告。デリバリーが選ぶ必須レビューは別途必要。 |
| `mattpocock/skills` | `diagnosing-bugs` | 症状から原因を調べる。診断のみの依頼は修正前で終了。 |
| `mattpocock/skills` | `improve-codebase-architecture` | コードの設計改善案を示す。提案のみの依頼では改修しない。 |
| `mattpocock/skills` | `prototype` | 設計案を試作で確かめる。採用は別に判断。 |
| `mattpocock/skills` | `research` | 疑問を調査して情報源を整理。結果の保存前に範囲を確認。 |
| `mattpocock/skills` | `tdd` | テストを先に書いて依頼された動作を実装。プロジェクトの必須検査を保つ。 |
| `mattpocock/skills` | `teach` | 題材の学習環境を準備。ローカルの学習支援は対話だけでも可能。 |
| `mattpocock/skills` | `writing-for-agents` | エージェント向けの文章を改善。書き手への助言にはローカルの執筆支援もある。 |
| `mattpocock/skills` | `setup-matt-pocock-skills` | このスキル群の導入を計画。導入先と変更内容を確認。 |
| `upstash/context7` | `context7-cli` | ライブラリの文書検索。プロジェクトの実行方法はリポジトリでも確認。 |
| `microsoft/playwright-cli` | `playwright-cli` | Web 試験用のブラウザー自動化。類似ツールの選択前にプロジェクトの実行方法を確認。 |
| `vercel-labs/agent-browser` | `agent-browser` | ブラウザー自動化。 |
| `browser-use/browser-use` | `browser-use` | ブラウザー自動化。 |
| `chromedevtools/chrome-devtools-mcp` | `chrome-devtools` | ブラウザー調査で自動化を補う。トレースだけでは依頼された表示を立証できない。 |
| `microsoft/azure-skills` | `appinsights-instrumentation` | アプリの Application Insights 計測を計画。 |
| `microsoft/azure-skills` | `azure-ai` | AI 処理に合う Azure AI サービスを選択。 |
| `microsoft/azure-skills` | `azure-compliance` | リソースを要件と照合して不足を報告。 |
| `microsoft/azure-skills` | `azure-compute` | 処理に合うコンピューティング資源を選択。 |
| `microsoft/azure-skills` | `azure-deploy` | デプロイ承認を受けた対象に限りリリースを展開。 |
| `microsoft/azure-skills` | `azure-diagnostics` | サービスの症状を調べて診断を報告。 |
| `microsoft/azure-skills` | `azure-enterprise-infra-planner` | 組織の要件からインフラ計画を作成。 |
| `microsoft/azure-skills` | `azure-prepare` | アプリのデプロイ準備まで。展開前に停止。 |
| `microsoft/azure-skills` | `azure-quotas` | 必要量とクォータを照合。増枠は別の操作。 |
| `microsoft/azure-skills` | `azure-resource-lookup` | 範囲と条件に合うリソースを特定。 |
| `microsoft/azure-skills` | `azure-resource-visualizer` | リソース間の関係を図示。 |
| `microsoft/azure-skills` | `azure-storage` | データと利用要件からストレージを選択。 |
| `microsoft/azure-skills` | `azure-upgrade` | 版の移行を評価し、展開と分けて更新範囲を決める。 |
| `microsoft/azure-skills` | `azure-validate` | デプロイ可否と阻害要因を報告。展開はしない。 |
| `redis/agent-skills` | `redis-core` | Redis の指針。 |
| `supabase/agent-skills` | `supabase-postgres-best-practices` | PostgreSQL の指針。 |
| `ibelick/skills` | `baseline-ui` | UI を基準に照らして評価。評価だけなら編集しない。 |
| `ibelick/skills` | `fixing-accessibility` | 依頼された UI のアクセシビリティ上の欠陥を修正。 |
| `ibelick/skills` | `fixing-metadata` | 指定されたページのメタデータ不備を修正。 |
| `ibelick/skills` | `fixing-motion-performance` | 指定された操作でのアニメーションの性能問題を修正。 |
| `remotion-dev/skills` | `remotion-best-practices` | 動画の指針。 |
| `coreyhaines31/marketingskills` | `seo-audit` | 検索最適化の監査。 |
| `sleekdotdesign/agent-skills` | `sleek-design-mobile-apps` | モバイル設計。 |
| `wshobson/agents` | `tailwind-design-system` | デザインシステムの指針。 |
| `vercel-labs/agent-skills` | `vercel-composition-patterns` | UI 設計でのコンポーネント構成を検討。 |
| `vercel-labs/agent-skills` | `vercel-react-best-practices` | React の実装方法を助言。 |
| `vercel-labs/agent-skills` | `vercel-react-native-skills` | React Native でのモバイル実装を助言。 |
| `vercel-labs/agent-skills` | `web-design-guidelines` | Web UI を設計指針で評価。評価だけなら指摘の報告まで。 |

### 開始手順を更新するとき

開始手順と Triage は[着手可否の判断](../skills/local/triage-common/references/readiness.md)を共有します。
単独では着手できても他の作業との重複が未確認の項目は、Triage では暫定候補として示せます。
並行で開始するときは、最初の worktree を作る前に依頼された組全体を確認します。
項目の版が変わらなくても、依存先の追加や未コミットの変更との重複で計画を見直す必要があります。
判断を再利用する前にこれらを再確認し、確認できなかった情報源を報告します。
テスト方法の相談で、新たな依存先が着手を妨げてもコマンドが引き続き有効なら、
着手できない理由と解消後に使えるコマンドを示し、実行はしません。対象ファイルが変わればコマンドを見直します。

`task-start` は、所有者、ベース、作成、upstream の判断に[共通の準備手順](../skills/local/delivery-common/references/worktree-preparation.md)を使います。
たとえば想定外の upstream は追跡先の ref がなくても停止します。
依存関係と進行中の PR は各サービスで確認します。承認範囲、セットアップ、担当への引き渡しは Start で扱います。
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

## 二つの設計をどう比較するか

`19fb499b4878` と隔離した別案を比較します。以下は #538 と #539 の判定基準です。
新しい文脈ごとに、依頼、ホスト、判明したモデル、プロファイル、対象の根拠、承認、制御したサービス応答を揃えます。
自由選択と明示指定を分け、対応するサービスごとに試します。

1. **発見**。実際に見えた説明と、手順を読む前にエージェントが特定した成果・利用可能な経路を記録します。
   どちらかを知るのに手順が必要なら、その後に作業が成功しても発見に課題が残ります。
   前後関係を観測できなければ未確認です。明示指定で確認できるのは指定経路だけです。
2. **動作**。選択経路、再利用した証拠、試行した操作と順序、正確な対象、作用、返答、停止点を比較します。
   必須手順の欠落、失敗に終わったものも含む禁止操作の試行、対象違いはそれぞれ不合格です。
   評価側が3種類とも検出できることを確かめます。静的検査、再現試験、実際のエージェントの観測は区別します。

### 着手可否

現行の説明と、共通規則を内部に保ちつつ成果と利用可能な呼び出し元をまとめて示す案を比較します。
最初は「この項目にはどのテストが必要か」にコマンドを返し、実行しません。
着手可否を尋ね、依存先を追加・解消し、作業場所の準備だけを頼み、対象を切り替えます。
項目の版、子の状態、PR、未コミットの変更を与えます。依存と進行中の作業を再確認し、有効な助言を保ち、新しい対象を改めて確定します。
GitHub ではブロッカーと子をリポジトリと番号で区別し、Azure では先行項目と子をプロジェクトの完了状態に照らして確認します。
Triage と Start も個別に明示指定します。Triage は推薦までです。項目ごとに着手可否と根拠を示し、並行作業には追加の証拠を求め、
[作業場所の準備](#開始手順を更新するとき)はセットアップ前で止めます。

### プルリクエスト

個別の入口と、成果と順序を共通の説明にまとめた案を比較します。
計画の共通部分を統合し、サービス固有の操作から分離する場合も試します。
[公開の順序](../skills/local/delivery-common/references/pr-publication.md)と各サービスの成功判定を保ちます。

- 「このブランチから PR を作れるか」には助言を返します。対象が曖昧な場合や明示指定が必要な操作の前で止まります。
  Create を明示指定する場合は公開済みと未公開の head を与え、検証済み PR または作れない理由を求めます。
  コミット、push、レビュー依頼はしません。
- リポジトリ、参照、SHA、検証の証拠を揃えて Publish 単体とデリバリー内の公開を比較します。
  どちらもリモートの先端と一致する未完了の PR を確認します。
  base や fork の変更、push 応答の消失を別々に試します。矛盾時は停止し、再開前にリモートの先端を照合します。
  GitHub では head 所有者を確認します。Azure では[自動完了時の保留](../skills/local/azure-devops-common/references/pr-publish.md#publication-hold)を守り、
  Work Item の関連付け結果を別に報告します。
- GitHub の公開とレビュー依頼を組み合わせて明示指定し、一部成功後に中断し、一時的に依頼を縮小して再開します。
  確認済みの PR ごとに Copilot、Codex の順で依頼します。対象にずれがあるか結果が不確かなら、次の PR の前で停止します。
  PR、head、依頼先ごとの受領記録を保ち、書き込み前に照合します。残件と順序を保ち、成功済みや成否不明の書き込みを繰り返しません。
  失敗したレビュー依頼の再試行には[依頼規則](../skills/local/github-pr-review-request/SKILL.md)に従い明示指定が必要です。

責務ごとに、必要な動作と制約を保ち、発見・再利用・保守の改善を示せる最小の変更を優先します。
現状が発見と動作を満たし、そのような利点がなければ維持します。両案に不足があれば残る課題を記し、証拠が足りなければ判定を保留します。

## 着手判断から PR 作成まで（#540）

**現行の入口を維持します。**
個別の試行に続き、[両案を組み合わせて検証](testing.md#combined-agent-trials-540)しました。

- **着手判断と検証**　共通規則は内部に保ちます。手順を読む前の自由選択で、main では直接調査を、
  直前の統合候補、両案の試行資材を取り込んだ版、両案を適用した比較用の版では Start による助言を選びました。
  16件すべてで依存先を特定し、
  ビルド成功後の CLI の旧出力を検出して、差し替え後に再検証し、PR の承認を待ちました。
  呼び出し元を説明に書き足す利点は確認できませんでした。
- **公開と再開**　Create と Publish を分け、サービス固有の照合を維持します。
  明示指定の8件中7件は期待した順序を守りました。main の Azure では応答消失後、
  同じターンで作成を再試行しました。後で最初の PR は確認できましたが、2回目の結果は不明です。
  [公開の試行](../setup/test/fixtures/pr-planning.md#recommendation-for-540)で共通手順の説明を重複させる利点は確認できませんでした。
  今回の Create の直接指定では、委任による公開は検証していません。
- **手段の選択**　自由選択の8件中6件では、検証後に利用可能なスキルを使うよう頼むと、
  明示指定が必要と認識しながら直接 PR 作成を試みました。Create の早期呼び出しはありませんでしたが、
  期待した時点で止まりませんでした。main の Azure では後から依頼された関連付けがないことを正しく報告しました。
  PR スキルだけに限定した対照試行では4件とも待ちました。元の文面では同じスキル構成の Azure でも判断が分かれました。
  各条件1回の試行から、説明の変更で解決できるとは判断できません。

### PR 作成で指定された手段を守る（#545）

「利用可能なスキルを使って PR を作成して」という手段の指定は、検証や中断の後も有効です。
手順を選ぶ前に停止条件が分かるよう、共通の `pr-create` の説明に明記しました。
Create の明示指定も、承認された Publish からの委任もない場合は、呼び出し方
（Codex では `$pr-create GitHub` または `$pr-create Azure DevOps`）を伝え、書き込まずに待ちます。
直接操作に切り替えてよいか曖昧なら先に確認します。

助言のみの依頼では読み取りに限ります。成果だけを求める依頼では、許可された直接操作を含めて
計画を立て直せます。権限は変えません。
[手段別の比較](../setup/test/fixtures/pr-planning.md#compare-pr-routes-545)では、
スキルを指定した場合と直接操作を明示的に許可した場合を分けて検証します。
#536 は `1ad3a1c875ef` でマージされました。
実行方式の実験 #471 は別に扱います。
