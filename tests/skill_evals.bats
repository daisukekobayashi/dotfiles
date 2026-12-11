#!/usr/bin/env bats

load 'helpers/test_helper.bash'

@test "evaluate-skill bundled preparation preserves sources and exercises fixture failure modes" {
  run python3 -m unittest discover -s "$(repo_root)/tests" -p skill_evals_test.py
  [ "$status" -eq 0 ]
}

@test "evaluate-skill refuses a Claude launch whose settings leave a configuration directory readable" {
  run python3 -m unittest discover -s "$(repo_root)/tests" -p evaluate_skill_config_check_test.py
  [ "$status" -eq 0 ]
}
