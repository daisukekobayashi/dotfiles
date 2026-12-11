---
status: accepted
---

# Claude eval の設定を設定ディレクトリと照合し、準備済みの起動に結び付ける

[English](0008-bind-claude-eval-settings-to-the-prepared-launch.md)

## 背景

いくつかの eval スイートは、パス制限のない `Read`、`Grep`、`Glob` (一部はさらに
`Bash`) を許可して Claude の候補を実行します。読み取りの拒否は、各スイートの
`claude-settings.json` が決まったホーム配下のパスに対して行います。#424 の
セキュリティレビュー (PR #428、保留候補 SECD1) は、この拒否が認証情報の実際の
置き場所と照合されていないことを指摘しました。起動側で `CLAUDE_CONFIG_DIR`、
`GH_CONFIG_DIR`、`XDG_CONFIG_HOME`、`AZURE_CONFIG_DIR` が別の場所を指すと、
そのディレクトリが露出します。transcript のチェックが走るのは、ツールの結果が
セッションに入った後です。
[#432](https://github.com/daisukekobayashi/dotfiles/issues/432) は起動前の
チェックを求めています。それまで `evaluate-skill` の `prepare.py` は `--settings`
なしで起動引数を組み立て、各スイートの policy (`verification-audit` では
`run.sh`) が自分のパスで `--settings` を追加していました。そのため、チェックが
読むファイルと起動が使うファイルは別の経路から来ていました。

## 決定

- **チェックの場所。** `prepare.py --agent claude` は、スイートが
  `execution.agents.claude.claude_settings` として宣言する設定を読みます。
  Claude、GitHub CLI、Azure CLI の設定ディレクトリを各 CLI と同じ規則で環境変数
  から解決し、カバーされないものがあれば、出力も workspace も作らずに止まります。
  `run.sh` を含め、Claude の準備はすべてここを通ります。チェックはそれらの
  ディレクトリ内のファイルを開かず、CLI も実行しません。
- **カバーの基準。** 指定されたままのディレクトリと、シンボリックリンクを解決した
  ディレクトリの両方が、`Read`、`Grep`、`Glob` の deny ルールと、sandbox 有効時の
  `sandbox.filesystem.denyRead` のすべてで拒否されるルートの内側にある必要が
  あります。ルートは `~/` と `//` の形だけを数えます。Claude は先頭が `/` 一つの
  パスを設定ファイルからの相対として扱うためです。
- **起動の出所を一つにする。** チェックが通ると、`prepare.py` は `launch_argv` の
  末尾に `--settings` とチェックしたファイルの絶対パスを付け、ランチャーは
  ほかの `--settings` を追加しません。`verification-audit` も、`run.sh` から渡す
  のをやめ、他のスイートと同じく `evals.json` で設定を宣言します。
- **記録。** `run.json` は `claude_config_check` に、状態、理由、設定ファイル、
  使った環境変数の値、各ディレクトリの解決元・パス・実パスを持ちます。設定の
  ないスイートはこれまでどおり準備し、`uncovered` と記録します。起動時にこれらの
  変数を変えないことは文書で定め、実行時には強制しません。

## 検討した選択肢

- **`run.json` に設定パスを記録し、ランチャーが引き続き `--settings` を追加する。**
  今は小さく済みますが、チェックしたものと別のファイルで起動することを防げません。
- **各スイートの `pre_run_checks` に載せる独立したチェックスクリプト。** コーディ
  ネーターがリストに従ったときにしか実行されず、スイートごとに繰り返す必要があります。
- **`uncovered` を記録するだけにし、判断はコーディネーターに任せる。** 設定
  ディレクトリを露出させる起動を止められません。
- **`run.sh` 用に `prepare.py --claude-settings` フラグを新設する。** 設定を指定する
  経路が二つになり、両者の優先規則も要ります。
- **`prepare.py` が起動環境を出力し、ランチャーがそれを適用する。** これらの変数を
  変える既存のランチャーはないので、`run.sh` と `stage_gh.py` に契約が増えるだけで、
  防げるケースがありません。

## 影響

- Claude の実行の準備は、その設定が解決後のすべての設定ディレクトリを拒否する
  まで失敗します。直し方は、環境を変えることではなく、スイートの設定にルートを
  足すことです。
- `Bash` を許可するスイートも、`~/.claude-envs`、`~/.azure`、`~/.config/gh` を
  拒否するようになります。
- チェックの対象は設定ディレクトリだけです。`CLAUDE_CONFIG_DIR` 未設定時の
  `~/.claude.json` と、環境変数で渡るトークンはフォローアップとして残ります。
