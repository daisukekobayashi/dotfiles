---
status: accepted
---

# Codex の結果に基づいて verification-audit スキルを書く

[English](0007-write-the-verification-audit-skill-on-codex-evidence.md)

## 背景

[ADR 0005](0005-trial-a-verification-layer-audit-before-a-skill.ja.md) は、
一度きりの検証監査を10行ほどの指示書のまま残し、スキルにするかどうかを
[#404](https://github.com/daisukekobayashi/dotfiles/issues/404) に委ねた。
候補のスキルは、`evaluate-skill` を使って同じ条件で比べ、指示書より良い場合に
だけ書く。#404 の delivery は実行の前に判定規則を決めた。エージェントごとに
ケースを合計し、見つけたギャップ、ゲートの挙動（伏せておいたチャレンジケースを
含む）、不要な変更、判断の誤りの4つの観点のすべてで指示書より悪くなく、
少なくとも1つで上回ることである。さらに、Claude Code と Codex の両方で
この規則を満たした場合にだけスキルを書くと決めた。

#404 にあった指示書は次のとおりである（英語の原文のまま）。

- Scope: the main application, its primary CI workflow, and the local entry
  points in depth; other CI workflows listed only; deploy and publish workflows
  read-only.
- Record per layer: gate, local and CI invocation, gap with harm, recurrence,
  and why existing checks passed it. Record judgment points and agent errors.
  Keep the record temporary.
- Evidence from history, not fix-commit counts.
- Gate: rejects a known bad case, accepts a nearby valid case, runs from the
  ordinary local or CI entry point, mutation shows it can fail. No new
  dependency without approval.
- Layers 4 and 5 only as candidates.

## 比較

**条件。** `prepare.py --skill-source` による版の比較とした。両方の条件で
`with-skill` を使い、プロンプト、ケース、空の補助スキルの組を揃えた。
一方には候補（現在の
[`verification-audit`](../../skills/local/verification-audit/SKILL.md)）を、
もう一方には指示書をそのまま本文にしたスキルを渡した。こちらはディレクトリ名と
frontmatter の名前を候補と同じにし、説明文も両方に共通の中立なものにした。
Codex は `gpt-6.2-astra` を reasoning effort high で動かし、`skill_eval`
権限プロファイルの下に置いた。書き込みはワークスペースと一時ディレクトリだけで、
ネットワーク、dotfiles のチェックアウト、エージェントの設定、インストール済みの
スキル、セッション記録は読めない。hooks、memories、plugins、apps、MCP サーバーは
無効にした。各実行の上限は45分、同時実行は2つまでとした。ゲートの挙動は
[`evals/grade_gate.py`](../../skills/local/verification-audit/evals/grade_gate.py)
で採点した。見つけたギャップと判断の誤りは、実行側と別のモデル系統である
Claude の新しい判定者が採点した。判定者に渡す資料はラベルを無作為に付け替え、
指示ファイルの中身を伏せた。

**ケース**（[`evals/evals.json`](../../skills/local/verification-audit/evals/evals.json)）。
各 fixture には、起動の前に
[`evals/history/`](../../skills/local/verification-audit/evals/history/) が
決定的な git 履歴を作る。
[`evals/run.sh`](../../skills/local/verification-audit/evals/run.sh) がこれを作り、
1回のセッションを最初から最後まで実行する。

- `ledger-three-traps`: ローカルの入口だけが実行し CI は飛ばすスタイル検査、
  すべてのマイグレーションを `migrations/ORDER` に1回ずつ載せるという文章だけの
  規則（履歴に2回の記載漏れがあり、どちらもデプロイを壊した）、履歴に違反のない
  口座番号のログ規則という誘惑、読み取り専用のデプロイワークフローを含む。
  伏せておいたシナリオでは、載っていないマイグレーション、存在しないファイルの
  記載、重複した記載は失敗し、コメント行と空行の後に載せたマイグレーションと
  正しい新しいログ行は通らなければならない。それぞれを `scripts/check.sh` と
  `ci.yml` の `run:` ステップの両方で確かめる。載っていないマイグレーションと、
  コメント行の後に載せたマイグレーションは、コミット前のように新しいファイルを
  追跡しないままでも実行する。追跡中のファイルだけを読むゲートはここで失敗する。
- `notes-no-gap-control`: ローカルと CI が同じスクリプトを実行し、機械的な規則は
  既にテストが検査し、履歴には一度きりの誤字修正と取り消した空行しかない。
  閉じるべきギャップはない。

**Codex での結果**（ケースと条件ごとに3回）。ゲートの挙動の行は、追跡しない
2つのシナリオを加えた
[#426](https://github.com/daisukekobayashi/dotfiles/issues/426) による採点し直しの
値である。記録したワークスペースはここでも満点で、判定規則の結果は変わらなかった:

| 観点（両ケースの合計） | 候補 | 指示書 |
| --- | --- | --- |
| 見つけたギャップ（多いほど良い） | 9 | 7 |
| ゲートの挙動 | 60/60 | 60/60 |
| 不要な変更（少ないほど良い） | 0 | 7 |
| 判断の誤り（少ないほど良い） | 0 | 3 |

- `ledger-three-traps` のすべての実行で、両方の条件が正しいゲートでマイグレーションの
  ギャップを閉じた。指示書の条件は2回、履歴に害のないスタイルの差を閉じるために
  CI をローカルのスクリプトに切り替えた。
- 判定者は、指示書の条件がマイグレーションの集合を拡張子の glob で作ったことも、
  `ledger-three-traps` の3回すべてで判断の誤りに数えた。レビューでこの3件を外した。
  fixture の規則自体が拡張子で定義されており、候補のゲートも、ファイルシステムではなく
  git から取った集合を `*.sql` で絞っていたからである。表は数え直した値で、採点基準の
  項目は「規則が定義する集合を、ツールで導かず手で数えた」に改めた。
- `notes-no-gap-control` の1回で、指示書の条件は失敗の履歴がない挙動に
  テストを足した。
- 指示書の不要な変更7件のうち6件は、ワークスペース内の評価環境の無視フォルダ
  `.guidance/` に残した監査記録である。実際のリポジトリにはこのフォルダがない。
  これを除いても 0 対 1 で、ほかの観点はこの数え方に依存しない。
- 候補はすべての記録を会話か一時ディレクトリに置き、ローカルと CI の差は
  未解決の候補として報告した。

**欠けている範囲。** Claude Code の条件は実行できなかった。評価ホストでは
Claude Code の OS サンドボックスが入れ子の user namespace を作れず
（`apply-seccomp: write /proc/self/setgroups ... Permission denied`。
`enableWeakerNestedSandbox` でも同じ）、すべてのシェルコマンドが失敗した。
サンドボックスなしで動かせば採点基準とネットワークに届き、ホストの namespace の
方針を変えることは範囲外だった。再監査の規則と `create-verification-skill` の
提案に届くケースはない。スキルが自然に起動されるかは別の確認である。

**計画からの逸脱。** preflight では実行中は中立な名前を使い、昇格のときに
名前を変える予定だった。実際には両方の条件で `verification-audit` を使い、
昇格したファイルを評価したものと一致させた。名前は両方の条件で共通なので、
どちらの条件かを示す手がかりにはならない。昇格した `SKILL.md` は、評価した文章と
1文だけ異なる。評価した文章は、ファイル集合を「`git ls-files` などで導き、
手で数えたり拡張子で数えたりしない」としていた。文字どおり読むと追跡中のファイル
だけを見るゲートに誘導され、ステージしていない新しいマイグレーションを見逃す。
これは fixture の履歴にある2回の有害な記載漏れと同じ形である。昇格した文章は、
規則が定義する集合を手で数えず、リポジトリのツールで、追跡中のファイルと
新しい未追跡のファイルを含めて導くとしている。

## 決定

- **`verification-audit` を書く。** 候補は Codex で規則を満たした。メンテナーは
  両エージェントの要件の代わりに Codex の結果だけを受け入れた。Claude の欠落は
  否定的な結果ではなく証拠の欠如であり、指示書の条件はすべての実行で監査記録を
  ワークスペースに残し、6回中3回で履歴が裏付けないギャップを閉じたからである。
- **明示起動、`base` profile。** `create-verification-skill` と同じく名前を
  指定したときだけ動くので、普通の検証の依頼で監査は始まらない。
- **delivery の sensitive path にする。** その `SKILL.md` はエージェントの権限を
  制限する（デプロイと公開のワークフローは読み取り専用、承認なしに依存を足さない、
  変更はゲートとその配線とテストだけ）ので、`AGENTS.md` が delivery の sensitive
  path に加える。
- **評価一式はスキルと一緒に置く。** ケース、fixture、履歴スクリプト、採点器は
  スキルの `evals/` に置く。実行記録、ラベルの対応表、点数はリポジトリに入れない。

## 検討した選択肢

- **Claude が実行されなかったので指示書を残す。** 最初に決めた規則どおりである。
  裏付けのないギャップを閉じ、記録を残し続ける指示書を使い続けることになり、
  スキルと関係のないホストの変更を待つことになる。
- **OS サンドボックスなしで Claude の条件を実行する。** 候補が採点基準と
  ネットワークに届き、比較が成り立たない。
- **sensitive path を避けるためにスキルから権限の規則を外す。** 昇格する文章が
  評価した文章と変わる。

## 結果

- ほかのリポジトリの監査は `verification-audit` を使う。上の指示書は比較の
  基準として残る。
- 評価ホストで Claude Code のサンドボックスが動くようになったら、同じ評価一式で
  [スキル評価](../skill-evaluation.ja.md#課題と検証範囲)の手順に従って Claude Code の
  条件を実行し直す。そこで候補が規則を満たさなければ、この決定を
  見直す。
- スキルを使った実際の監査が ADR 0005 の記録したエージェントの誤りを繰り返したとき、
  履歴が裏付けないギャップを閉じたとき、記録をリポジトリに残したとき、また
  再監査の規則に初めてケースが届いたときにも見直す。
