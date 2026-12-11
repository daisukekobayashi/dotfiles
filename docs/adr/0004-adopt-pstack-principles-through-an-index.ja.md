---
status: accepted
---

# pstack の原則を索引を通じて取り込む

[English](0004-adopt-pstack-principles-through-an-index.md)

## 背景

上流の pstack（[`cursor/plugins@0b46ec3`](https://github.com/cursor/plugins/tree/0b46ec399d55f2829e88822998f53b84944837d3/pstack)）
には24の原則があり、それぞれが `disable-model-invocation: true` を持つ
`principle-*` skill です。`poteto-mode` は Principles 節でそれらを一覧にし、
適用する原則の leaf を読み、原則名とそれが変えた判断を名指しします。

[ADR 0001](0001-pstack-principles-in-delivery.ja.md) は pstack を、実物を確かめることと
繰り返す誤りを構造で防ぐことの2原則と読み、delivery のフェーズの記述に短いルールを
書き込みました。ローカルでは `prove-it-works`・`encode-lessons-in-structure`・
`explain-the-number` が索引のない別々の `base` skill で、抑制側の原則は
[#310](https://github.com/daisukekobayashi/dotfiles/issues/310) によるグローバルルールの
一部としてしかありませんでした。
[#255](https://github.com/daisukekobayashi/dotfiles/issues/255) の delivery
（[PR #309](https://github.com/daisukekobayashi/dotfiles/pull/309)）では、local review が
4ラウンドにわたり同じ領域で新しい欠陥を見つけ、各修正は1つの共通の前提のもとで手順を
足し続けました。推奨された設計も、元にした上流 skill よりずっと重いものでした。
[#311](https://github.com/daisukekobayashi/dotfiles/issues/311) の範囲を決める中で、
原則ごとに1文の delivery ルールにすると各ルールの一部が落ち、delivery の中でしか
効かないことが分かりました。

[#319](https://github.com/daisukekobayashi/dotfiles/issues/319)
（[PR #329](https://github.com/daisukekobayashi/dotfiles/pull/329)）は残りの16原則を
分類し、このリポジトリに記録された再発がなかったため leaf を加えませんでした。5つは
根拠待ちのまま残り、Experience First と Build the Lever はローカルの規則と衝突する
ため不採用でした。これらの skill は `base` profile を使うすべてのリポジトリに
インストールされるので、ここで記録された失敗だけでなく、そうしたリポジトリでの
使われ方も原則の根拠になります（[#338](https://github.com/daisukekobayashi/dotfiles/issues/338)）。

## 決定

### 索引と leaf

`principles` skill を索引とします。上流の24原則すべてを、いつ適用するかと、次の
扱いのどれか1つとともに列挙します。

- **leaf:** 根拠に基づいて採用し、`principle-<title>` skill が全文を持つ。
- **既存:** 既存の skill やルールがその原則の中核の判断を担う。例: Exhaust the
  Design Space は `arena`、Never Block on the Human はグローバルの承認の段階。
  参照先が担わない部分は行に書く。
- **不採用:** ローカルの規則と衝突する、または当てはまる対象がない。理由を書く。
- **根拠待ち:** 衝突はないが、記録された根拠がまだない。下に定める根拠があれば
  leaf に昇格できる。

leaf の根拠は、記録された再発や失敗、またはこれらの skill を使うリポジトリでの
代表的なユースケースで、この ADR と skills profile の文書に書きます。ユースケースの
出どころのリポジトリは非公開のこともあるため、issue や PR の引用は求めません。
文書化された上流の実践はユースケースを補強しますが、それだけでは根拠にならず、
選定は選定のまま保たれます。

leaf は、#255 の根拠で選んだ `principle-attack-the-premise`・
`principle-subtract-before-you-add`・`principle-laziness-protocol`・
`principle-fix-root-causes`・`principle-redesign-from-first-principles` と、上流に
合わせて改名した `principle-prove-it-works`・`principle-encode-lessons-in-structure`・
`principle-explain-the-number`、そして #338 が次のユースケースで採用した7つです。

- `principle-minimize-reader-load`: 値が1か所からしか呼ばれないラッパーと共有の
  可変フィールドを通って流れるモジュールのレビュー。
- `principle-model-the-domain`: 機能が増えるたびにフェーズの確認と対になる
  真偽値が増えるワークフロー。
- `principle-boundary-discipline`: 内部の関数が同じフィールドを何度も確かめる
  CLI や設定ローダー。
- `principle-type-system-discipline`: 2つの ID 文字列や単位を取り違えやすい
  TypeScript や Rust の API。
- `principle-make-operations-idempotent`: クラッシュ後に再実行する setup や移行の
  コマンド。このリポジトリの `setup.sh skills` の再実行もその例です。
- `principle-experience-first`: 合意した機能の中での CLI のエラー出力やライブラリの
  呼び出し形の選択。合意した成果と範囲の中の設計選択に適用し、製品の方向や機能の
  範囲を変えるトレードオフは、`shared-understanding` が尋ねるユーザーの意図のまま
  です。
- `principle-build-the-lever`: 多数のファイルにわたる繰り返しの編集や確認を小さな
  スクリプトで行い、再実行して確かめること。小さな再実行可能なツールが実行や検証を
  再現可能にする作業に適用し、ツールをリポジトリに残すかはグローバルの範囲の規則と
  承認の段階が決めます。

旧名の skill は残しません。ユーザーが skills の
setup を再実行すると、存在しなくなった skill へのリンクは外れます。

agent が自分で起動する原則の skill は索引だけで、その description が leaf の適用
場面を挙げ、pstack の原則が名前（title または上流の skill 名）で言及されたときにも
起動します。この名前の条件は言及があったときだけ当たるので、下で退けた作業開始時の
条件とは違います。leaf は上流と同じく両 agent で明示起動のみ
（`disable-model-invocation: true` と `allow_implicit_invocation: false`）で、
索引か workflow skill のリンクから読みます。原則を適用するときは、その leaf または
参照先を全文読み、原則名とそれが変えた判断を、その判断を報告する行に書きます。
報告に専用の欄は設けません。

新しい leaf は上流の本文を保ちます。leaf がタスクに適用される承認・安全・範囲の
規則と衝突するときはそれらの規則が優先し、leaf の `Source` 節にその差分を列挙します。
`principle-experience-first` と `principle-build-the-lever` は、明示起動した読み手に
上の範囲が見えるよう `description` だけを書き換え、本文は上流のまま保ちます。
`principle-type-system-discipline` は、どのローカル profile もインストールしない
skill への案内を外します。
索引と leaf は、タスクに適用される承認・安全・範囲の規則を超える権限を追加しません。

### 依存の方針

索引は15の leaf にリンクします。そのため `skills export` は leaf を一緒に運び、
索引が必要とする leaf を除外すると失敗します。既存の skill、グローバルルール、
外部 skill はリンクせず名前で示します。leaf から索引へはリンクしません。
workflow skill は使う leaf へのリンクを保ちます。

delivery は索引に依存しません。`delivery-common` は索引をリンクせず名前で示し、
フェーズのルールは索引がなくても成り立ちます。これは ADR 0001 の依存の方針が
すべての pstack skill にすでに求めていることです。そのため export した `github`
bundle の依存は、引き続き `delivery-common` と `worktree-runtime-cleanup` だけです。

### 役割

- `ai-rules/base/global.md` のグローバルルールは、再発する失敗や完了の根拠のルール
  のような、常に効く短い形を持ちます。語数の上限内にとどまり、索引を指しません。
- 索引と leaf は全文を持ち、delivery の内外を問わず原則を適用するときに読みます。
- delivery のフェーズの記述は、ADR 0001 のもとで、どのフェーズが原則を適用するかを
  示します。抑制側の leaf を delivery のフェーズにつなぐのは #311 の作業です。

## 検討した選択肢

- **原則ごとに1つの delivery ルール。** 各ルールの一部が落ち、delivery の中でしか
  効かないため採用しませんでした。
- **24原則すべてを leaf として取り込む。** この環境では根拠に基づいて原則を選ぶため
  採用しませんでした。
- **leaf を model-invocable にする。** 入口を1つにすると各 agent の skill 一覧の
  description が1つで済み、上流とも一致するため採用しませんでした。
- **索引の description に作業開始時の条件を置く。** ほぼすべての作業で索引を
  読む指示になるため採用しませんでした。上流では、ユーザーが明示的に入る
  `poteto-mode` に原則一覧が入っています。
- **旧名の stub を残す。** 旧名に依存する公開の契約や保存データはなく、setup が
  旧リンクを外すため採用しませんでした。

### 原則一覧をコンテキストに置く方法

[#341](https://github.com/daisukekobayashi/dotfiles/issues/341) では、現行の索引、
上流の `poteto-mode` と同じく本文に一覧を入れた明示モード、グローバルルールから
索引を読むよう促す案を比較しました。原則一覧への入口は現行の索引に揃えます。
作業の開始時から一覧を参照したいユーザーは、同じ索引を明示起動できます。
エージェントは適用する原則の leaf または参照先だけを必要時に全文読みます。

同じ一覧と明示起動専用の leaf を持つ合成プロジェクトを条件ごとに新しく用意しました。
再試行を設計する依頼と、原則が不要な計算の依頼を対照にし、Codex CLI 0.172.0 と
Claude Code 2.1.332 のリクエストをループバックで捕捉しました。明示起動には Codex の
App Server の skill 入力と Claude Code のスラッシュコマンドを使用しました。
後続リクエストの確認では、受信器から定型の応答を返しました。

| 案 | 両 CLI のモデルリクエストで確認した内容 | コンテキスト負荷 |
| --- | --- | --- |
| 現行の description トリガー | 再試行の依頼でも計算の依頼でも、初回に description が入りました。索引を明示起動すると、初回と検証した次のターンに一覧が入りました。 | 通常の作業では description が入り、索引を選ぶと一覧が入ります。 |
| 一覧を本文に持つ明示モード | モードを明示起動すると、初回と検証した次のターンに同じ一覧が入りました。モードを用意して起動しない計算の対照では、現行索引の description が入りました。 | モードに入ると一覧が入ります。別の入口には配線と、索引と共有する一覧の管理が必要です。 |
| グローバルルールからの短い案内 | 両方の依頼の初回に案内と description が入りました。Claude Code で定型の `Skill` 呼び出しを返すと、後続リクエストに一覧が入りました。 | 全作業で案内が入り、一覧の読み込みには別の操作が要ります。 |

初回リクエストに leaf の本文が入ったケースはありませんでした。後続の検証では、
明示起動した一覧がテストした会話の履歴に残ることを確認しました。コンテキストの
圧縮後の挙動と、実モデルの判断への効果は未計測です。明示モードで観測した利点は
既存の索引の明示起動でも得られ、グローバル案の指示は原則が不要な依頼にも入ります。

`global.md` は [`compose_rules.bats`](../../tests/compose_rules.bats) が検査する
1,287語の枠を使い切っています。枠を空けるなら、例えば Final Response の
ルールを短く言い換え、確認を実行したか、その結果、見送った確認の報告要件を
保つ方法があります。今回は既存の文面を維持します。スキルの description を
変更する場合は、別途 [測定した上限](../skills-profiles.ja.md#skill-の-description-の長さ)
に従います。

## 影響

- delivery の外では agent が索引を description に従って選べ、ユーザーも明示起動
  できます。delivery の中では #311 のフェーズの記述からも抑制側の原則に届きます。
- 改名の後、ユーザーは skills の setup を再実行します。それまでは旧名のリンクが
  壊れたままです。
- 根拠待ちの原則を昇格させるには、上に定める根拠と leaf が必要で、索引の行も一緒に
  変わります。#338 の後、根拠待ちと不採用の原則はありません。これらの扱いは、上流の
  後のリビジョンが加える原則のために残します。
- 前回の実行より後に加わった leaf を入れるには、ユーザーが skills の setup を
  再実行します。それまでは、索引からそれらの leaf へのリンクは解決しません。
