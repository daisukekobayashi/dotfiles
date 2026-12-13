---
status: accepted
---

# upstream の pstack ワークフロー系スキルを分類する

[English](0006-classify-upstream-pstack-workflow-skills.md)

## 背景

[ADR 0004](0004-adopt-pstack-principles-through-an-index.ja.md) は、upstream の
pstack の24の原則を leaf、covered、not adopted、deferred に分類した。ワークフロー系
スキルは `arena`、`interrogate`、`blast-radius`、`create-verification-skill` の
ように1つずつ移植され、残りの扱いは記録されていなかった。

[ADR 0005](0005-trial-a-verification-layer-audit-before-a-skill.ja.md) によれば、
形式手法に詳しくないメンテナーは、エージェントが提案しない限り形式検証を始めない。
ADR 0005 は、形式検証スキル、`statechart`、`create-verification-skill` の
feature map の実例、そして提案をどこに置くかを
[#402](https://github.com/daisukekobayashi/dotfiles/issues/402) に委ねた。

upstream は形式検証スキルを2か所で案内する。`setup-pstack` はセットアップ時に
一度だけ提案し、`poteto-help` は質問が競合、不変条件、テストの届きにくいケースに
関わるときにスキル名を挙げる。ローカルの `create-verification-skill` は、upstream の
`references/feature-map-example/` を最初から含めておらず、機能ごとの手順は
upstream の固定された4つの見出しではなく、記載する項目を並べて定めている。
最初の移植（`07f384a`）にも、その後の変更（`32324f9`、
[#375](https://github.com/daisukekobayashi/dotfiles/pull/375)）にも、その理由は
記録されていない。

## 決定

### 分類

[`cursor/plugins@e8c120c`](https://github.com/cursor/plugins/tree/e8c120c934bfba4e95da2644a9fa573181c92bff/pstack)
の upstream `pstack/skills/` 配下のすべてのスキルに、ADR 0004 と同じ4つの区分の
うち1つを理由とともに与える。

- **Adopted:** 同名のローカルスキル。行にはローカルでの変更点か、移植する Issue
  を書く。
- **Covered:** 既存のスキルやルールが、そのスキルの中心となる判断を担う。行には
  その対象が取りこぼすものを書く。
- **Not adopted:** ローカルのルールと衝突する、または適用する対象がない。
- **Deferred:** 衝突はないが、まだ根拠がない。行には昇格させる根拠を書く。

分類表は [skills profile の文書](../skills-profiles.ja.md#upstream-workflow-skill-classification)
に置き、固定した commit を記録する。原則の行は ADR 0004 のとおり `principles`
索引に残す。採用済みのスキルは、それぞれの出典リビジョンを保つ。後で upstream と
照合するときは、固定する commit と行をまとめて更新する。

### 根拠

ADR 0004 の根拠のルールをワークフロー系スキルにも適用する。採用には、記録された
再発や失敗、またはこれらのスキルを使うリポジトリでの代表的なユースケースが要る。
upstream の文書化された慣行はユースケースを補強するが、それだけでは根拠にならない。
以下の採用は次のユースケースを記録する。

- **形式検証スキル。** 手順が交互に進みうるリトライや再開の経路。たとえば
  delivery の再開や、クラッシュ後の `setup.sh skills` の再実行である。テストは
  その出来事の順序の一部にしか届かない。
- **`statechart`。** 形式手法に詳しくないメンテナーが、TLC の反例と Lean の証明を
  平易な言葉の経路と図として読む。upstream の `create-formal-verification-skill`
  も、生成するスキルに TLA+ の結果を `/statechart` で読むよう指示する。
- **feature map の実例と見出し。** 別々のリポジトリで生成した検証スキルが1つの形を
  共有し、`maintain-verification-skill` が機能ごとに照合できる。

### 形式検証

- `create-formal-verification-skill`、`maintain-formal-verification-skill`、
  `statechart` を採用する。[#409](https://github.com/daisukekobayashi/dotfiles/issues/409)
  がこれらをまとめて移植する。
- 提案は `principle-prove-it-works` に置き、検証計画が競合、不変条件、または
  テストの届きにくい別のケースに関わり、かつプロジェクトに形式検証スキルが
  ないときに `create-formal-verification-skill` を勧める、条件付きの1つの提案と
  する。提案では、守るべき約束、それを破りうる出来事の順序、コストを平易な言葉で述べる。提案は
  一度だけ行い、同じ会話またはタスクの中では断られた後に繰り返さない。断られた
  ことをセッションをまたいで記録するものはない。断りを続けたいユーザーは、自分の
  指示ファイルにそう書く。
- leaf は明示起動専用なので、提案がエージェントに届くのは `principles` 索引か
  ワークフロー系スキルのリンクを通したときだけである。グローバルルールでは
  繰り返さない。
- 提案文は #409 と一緒に入れる。インストールされていないスキルを提案文が
  名指ししないようにするためである。
- `statechart` は最初の TLA+ 実行で mise を通じて TLC と Java をダウンロードし、
  ネットワークアクセスを必要とし、Lean のツールチェーンを固定する。これらの手順は
  既存のグローバルな承認の段階に従う。スキル本体と描画手順はそれぞれ承認条件を
  明記しているため、どちらも `AGENTS.md` の `Delivery sensitive paths` に載せている。

### feature map

[#410](https://github.com/daisukekobayashi/dotfiles/issues/410) は、upstream の
`references/feature-map-example/` と、機能ごとの固定された4つの見出しを
`create-verification-skill` に移植する。

## 検討した選択肢

- **既存のローカルリビジョン `0b46ec3` に固定する。** 採用済みスキルの固定と
  そろうが、upstream がその後に加えた `no-prose` と `reframe` が分類されないまま
  残る。
- **具体的なギャップが見つかるまで形式検証スキルを保留する。** #398 では
  見つからなかった。しかし提案には指し示すスキルが要り、ADR 0005 は、形式手法が
  メンテナーに届く道を提案と決めた。
- **生成した TLA+ のチェックを読む必要が出るまで `statechart` を保留する。**
  依存は重い。メンテナーは、最初のチェックから形式検証の結果を平易な言葉で
  受け取れるよう、採用を選んだ。
- **feature map を実例も固定見出しもないまま保つ。** それらがないことに起因する
  失敗はない。メンテナーは、生成するスキルに共通の1つの形を選んだ。
- **断られた提案を永続させる。** エージェントがプロジェクトの指示ファイルに
  書き込むことになり、独自の承認の問題を持つ新しい契約になる。
- **提案をグローバルルールか索引の description に置く。** グローバルルールは、
  ADR 0005 が似たルールについて述べたとおり、すべてのプロジェクトで発火する。
  索引の description は
  [計測に基づく description の上限](../skills-profiles.ja.md#skill-の-description-の長さ)
  の対象である。
- **ワークフロー系スキルに別の根拠のルールを設ける。** 原則とワークフロー系スキルで
  採用の基準が2つに分かれる。

## 影響

- #409 が提案と、提案が名指しするスキルを入れるまで、エージェントは形式検証を
  提案しない。
- upstream が `e8c120c` より後に加えたスキルは、次の照合で固定を更新するまで
  行を持たない。
- Deferred の行は昇格の根拠を書く。昇格させるには、その根拠と専用の Issue が要る。
