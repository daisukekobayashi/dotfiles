#!/usr/bin/env bats

load 'helpers/test_helper.bash'

@test "evaluate-skill bundled preparation preserves sources and exercises fixture failure modes" {
  run python3 -m unittest discover -s "$(repo_root)/tests" -p skill_evals_test.py
  [ "$status" -eq 0 ]
}

@test "evaluate-skill launches Claude with settings that deny the configuration directories" {
  run python3 -m unittest discover -s "$(repo_root)/tests" -p evaluate_skill_config_check_test.py
  [ "$status" -eq 0 ]
}

@test "the local-round suite prepares, launches, grades and compares without a paid session" {
  run python3 -m unittest discover -s "$(repo_root)/tests" -p local_round_eval_test.py
  [ "$status" -eq 0 ]
}
