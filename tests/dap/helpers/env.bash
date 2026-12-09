dap_e2e_repo_root() {
  git -C "${BATS_TEST_DIRNAME}" rev-parse --show-toplevel
}

dap_e2e_setup() {
  local base
  base="${BATS_TEST_TMPDIR:-/tmp}/nvim-dap-e2e"
  DAP_E2E_RUN_ID="dap-${BATS_TEST_NUMBER:-0}-${BATS_TEST_NAME//[^A-Za-z0-9_]/_}-$$"
  DAP_E2E_SAFE_ID="t${BATS_TEST_NUMBER:-0}p$$"
  DAP_E2E_RUN_DIR="${base}/${DAP_E2E_RUN_ID}"
  DAP_E2E_LOG_DIR="${DAP_E2E_RUN_DIR}/logs"
  mkdir -p "${DAP_E2E_LOG_DIR}" "${DAP_E2E_RUN_DIR}/runtime"
  chmod 700 "${DAP_E2E_RUN_DIR}/runtime"
  export DAP_E2E_RUN_ID DAP_E2E_SAFE_ID DAP_E2E_RUN_DIR DAP_E2E_LOG_DIR
}

dap_e2e_suite_setup() {
  if [ "${DAP_E2E:-}" != "1" ]; then
    skip "set DAP_E2E=1 to run DAP E2E tests"
  fi
  dap_e2e_setup
}

dap_e2e_suite_teardown() {
  dap_e2e_teardown
}

dap_e2e_teardown() {
  if [ -n "${DAP_E2E_COMPOSE_DIR:-}" ]; then
    if [ -n "${DAP_E2E_PROJECT_DIR:-}" ]; then
      # shellcheck disable=SC2097,SC2098 # The prefix exports the same value to Compose.
      COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-}" \
        DAP_E2E_IMAGE="${DAP_E2E_IMAGE:-}" \
        DAP_E2E_PROJECT_DIR="${DAP_E2E_PROJECT_DIR:-}" \
        DAP_E2E_NODE="${DAP_E2E_NODE:-}" \
        DAP_E2E_COOKIE="${DAP_E2E_COOKIE:-}" \
        DAP_E2E_HOSTNAME="${DAP_E2E_HOSTNAME:-}" \
        docker compose --project-directory "${DAP_E2E_COMPOSE_DIR}" exec -T app \
          chown -R "$(id -u):$(id -g)" "${DAP_E2E_PROJECT_DIR}" >/dev/null 2>&1 || true
      if [ -n "${DAP_E2E_IMAGE:-}" ]; then
        docker run --rm -v "${DAP_E2E_PROJECT_DIR}:${DAP_E2E_PROJECT_DIR}" "${DAP_E2E_IMAGE}" \
          chown -R "$(id -u):$(id -g)" "${DAP_E2E_PROJECT_DIR}" >/dev/null 2>&1 || true
      fi
    fi

    COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-}" \
      DAP_E2E_IMAGE="${DAP_E2E_IMAGE:-}" \
      DAP_E2E_PROJECT_DIR="${DAP_E2E_PROJECT_DIR:-}" \
      DAP_E2E_NODE="${DAP_E2E_NODE:-}" \
      DAP_E2E_COOKIE="${DAP_E2E_COOKIE:-}" \
      DAP_E2E_HOSTNAME="${DAP_E2E_HOSTNAME:-}" \
      docker compose --project-directory "${DAP_E2E_COMPOSE_DIR}" down -v >/dev/null 2>&1 || true
  fi

  if [ -n "${DAP_E2E_DOCKER_CONTAINER:-}" ]; then
    if [ -n "${DAP_E2E_PROJECT_DIR:-}" ]; then
      local chown_image
      chown_image="${DAP_E2E_IMAGE:-$(dap_e2e_image_tag)}"
      docker exec "${DAP_E2E_DOCKER_CONTAINER}" \
        chown -R "$(id -u):$(id -g)" "${DAP_E2E_PROJECT_DIR}" >/dev/null 2>&1 || true
      docker run --rm -v "${DAP_E2E_PROJECT_DIR}:${DAP_E2E_PROJECT_DIR}" "${chown_image}" \
        chown -R "$(id -u):$(id -g)" "${DAP_E2E_PROJECT_DIR}" >/dev/null 2>&1 || true
    fi
    docker rm -f "${DAP_E2E_DOCKER_CONTAINER}" >/dev/null 2>&1 || true
  fi

  if [ "${DAP_E2E_KEEP:-}" = "1" ]; then
    printf 'keeping DAP E2E run dir: %s\n' "${DAP_E2E_RUN_DIR:-}" >&3
    return
  fi

  if [ -n "${DAP_E2E_RUN_DIR:-}" ] && [ -d "${DAP_E2E_RUN_DIR}" ]; then
    rm -rf "${DAP_E2E_RUN_DIR}"
  fi
}

dap_e2e_copy_fixture() {
  local source target
  source="$1"
  target="${DAP_E2E_RUN_DIR}/project"
  mkdir -p "${target}"
  cp -R "${source}/." "${target}/"
  printf '%s\n' "${target}"
}

dap_e2e_nvim() {
  local root
  root="$(dap_e2e_repo_root)"

  env \
    DAP_E2E_RUN_DIR="${DAP_E2E_RUN_DIR}" \
    DAP_E2E_LOG_DIR="${DAP_E2E_LOG_DIR}" \
    XDG_CACHE_HOME="${DAP_E2E_RUN_DIR}/cache" \
    XDG_RUNTIME_DIR="${DAP_E2E_RUN_DIR}/runtime" \
    NVIM_LOG_FILE="${DAP_E2E_LOG_DIR}/nvim.log" \
    nvim --headless --clean -u NONE -l "${root}/tests/dap/helpers/runner.lua" -- "$@"
}

dap_e2e_require_command() {
  local command_name
  command_name="$1"
  command -v "${command_name}" >/dev/null 2>&1 || skip "${command_name} is required for this DAP E2E test"
}

dap_e2e_elixir_ls_debugger_path() {
  if command -v elixir-ls-debugger >/dev/null 2>&1; then
    command -v elixir-ls-debugger
    return
  fi

  local mason_debugger="${HOME}/.local/share/nvim/mason/bin/elixir-ls-debugger"
  if [ -x "${mason_debugger}" ]; then
    printf '%s\n' "${mason_debugger}"
    return
  fi

  return 1
}

dap_e2e_local_elixir_ls_preflight() {
  dap_e2e_require_command elixir
  dap_e2e_require_command erl

  local debugger_path elixir_minor otp_release debugger_dir ls_version
  debugger_path="$(dap_e2e_elixir_ls_debugger_path)" || skip "elixir-ls-debugger is required for this DAP E2E test"
  elixir_minor="$(elixir -e 'System.version() |> Version.parse!() |> then(&"#{&1.major}.#{&1.minor}") |> IO.write()')"
  otp_release="$(erl -noshell -eval 'io:format("~s", [erlang:system_info(otp_release)]), halt().' 2>/dev/null)"
  debugger_dir="$(dirname "$(readlink -f "${debugger_path}")")"
  ls_version="$(cat "${debugger_dir}/VERSION" 2>/dev/null || true)"

  if [ "${elixir_minor}" = "1.19" ] && [ "${ls_version}" = "0.29.3" ]; then
    skip "local ElixirLS 0.29.3 does not compile under Elixir 1.19/OTP ${otp_release}; run Docker/Compose E2E or install a compatible local ElixirLS toolchain"
  fi
}

dap_e2e_python_path() {
  if command -v mise >/dev/null 2>&1; then
    local mise_python
    mise_python="$(mise which python 2>/dev/null || true)"
    if [ -n "${mise_python}" ]; then
      printf '%s\n' "${mise_python}"
      return
    fi
  fi

  if command -v python3 >/dev/null 2>&1; then
    command -v python3
    return
  fi

  command -v python 2>/dev/null
}

dap_e2e_local_python_preflight() {
  local adapter python
  python="$(dap_e2e_python_path)" || skip "python is required for this DAP E2E test"
  adapter="$(dap_e2e_mason_bin_path debugpy-adapter)" || \
    skip "debugpy-adapter is required for local Python DAP E2E"

  DAP_E2E_PYTHON="${python}"
  PATH="$(dirname "${adapter}"):${PATH}"
  export DAP_E2E_PYTHON PATH
}

dap_e2e_mason_bin_path() {
  local command_name mason_command
  command_name="$1"
  if command -v "${command_name}" >/dev/null 2>&1; then
    command -v "${command_name}"
    return
  fi

  mason_command="${HOME}/.local/share/nvim/mason/bin/${command_name}"
  if [ -x "${mason_command}" ]; then
    printf '%s\n' "${mason_command}"
    return
  fi

  return 1
}

dap_e2e_local_node_preflight() {
  dap_e2e_require_command node
  dap_e2e_mason_bin_path js-debug-adapter >/dev/null || \
    skip "js-debug-adapter is required for local Node DAP E2E"
}

dap_e2e_local_rust_preflight() {
  dap_e2e_require_command cargo
  dap_e2e_mason_bin_path codelldb >/dev/null || \
    skip "codelldb is required for local Rust DAP E2E"
}

dap_e2e_build_rust_fixture() {
  local project_dir
  project_dir="$1"
  cargo build --manifest-path "${project_dir}/Cargo.toml"
}

dap_e2e_require_docker() {
  dap_e2e_require_command docker
  docker info >/dev/null 2>&1 || skip "Docker daemon is required for this DAP E2E test"
}

dap_e2e_require_compose() {
  dap_e2e_require_docker
  docker compose version >/dev/null 2>&1 || skip "Docker Compose v2 is required for this DAP E2E test"
}

dap_e2e_image_tag() {
  local language
  language="${1:-elixir}"

  case "${language}" in
    elixir)
      printf '%s\n' "dotfiles-dap-e2e-elixir:0.29.3-elixir-1.18.4-otp-27"
      ;;
    python)
      printf '%s\n' "dotfiles-dap-e2e-python:3.14-debugpy-1.8.17"
      ;;
    node)
      printf '%s\n' "dotfiles-dap-e2e-node:24-js-debug-1.117.0"
      ;;
    rust)
      printf '%s\n' "dotfiles-dap-e2e-rust:1.91-codelldb-1.12.2"
      ;;
    *)
      printf 'unknown DAP E2E image language: %s\n' "${language}" >&2
      return 1
      ;;
  esac
}

dap_e2e_build_image() {
  local language root image
  language="${1:-elixir}"
  root="$(dap_e2e_repo_root)"
  image="$(dap_e2e_image_tag "${language}")"

  docker build \
    -t "${image}" \
    -f "${root}/tests/dap/fixtures/${language}/docker/Dockerfile" \
    "${root}/tests/dap/fixtures/${language}/docker"
}

dap_e2e_remote_node_name() {
  printf 'dap_e2e%s\n' "${DAP_E2E_SAFE_ID}"
}

dap_e2e_remote_hostname() {
  printf 'dape2e%s\n' "${DAP_E2E_SAFE_ID}"
}

dap_e2e_remote_cookie() {
  printf 'cookie%s\n' "${DAP_E2E_SAFE_ID}"
}

dap_e2e_wait_for_docker_node() {
  local container node attempt
  container="$1"
  node="$2"

  for attempt in $(seq 1 60); do
    if docker exec "${container}" epmd -names 2>/dev/null | grep -Fq "name ${node}"; then
      return 0
    fi
    sleep 1
  done

  docker logs "${container}" >&3 || true
  return 1
}

dap_e2e_start_docker_container() {
  local language project_dir image node cookie hostname
  if [ "$#" -eq 1 ]; then
    language="elixir"
    project_dir="$1"
  else
    language="$1"
    project_dir="$2"
  fi

  image="$(dap_e2e_image_tag "${language}")"
  node="$(dap_e2e_remote_node_name)"
  cookie="$(dap_e2e_remote_cookie)"
  hostname="$(dap_e2e_remote_hostname)"

  DAP_E2E_DOCKER_CONTAINER="dap-e2e-${DAP_E2E_SAFE_ID}"
  DAP_E2E_PROJECT_DIR="${project_dir}"
  DAP_E2E_IMAGE="${image}"
  DAP_E2E_COOKIE="${cookie}"
  DAP_E2E_NODE="${node}"
  DAP_E2E_HOSTNAME="${hostname}"
  DAP_E2E_REMOTE_NODE="${node}@${hostname}"
  export DAP_E2E_DOCKER_CONTAINER DAP_E2E_PROJECT_DIR DAP_E2E_IMAGE DAP_E2E_COOKIE
  export DAP_E2E_NODE DAP_E2E_HOSTNAME DAP_E2E_REMOTE_NODE

  case "${language}" in
    elixir)
      docker run -d \
        --name "${DAP_E2E_DOCKER_CONTAINER}" \
        --hostname "${hostname}" \
        -e DAP_E2E_NODE="${node}" \
        -e DAP_E2E_COOKIE="${cookie}" \
        -v "${project_dir}:${project_dir}" \
        -w "${project_dir}" \
        "${image}" \
        bash -lc 'mix compile && elixir --sname "${DAP_E2E_NODE}" --cookie "${DAP_E2E_COOKIE}" -S mix run --no-halt -e "DapE2E.Waiter.wait()"'

      dap_e2e_wait_for_docker_node "${DAP_E2E_DOCKER_CONTAINER}" "${node}"
      ;;
    python)
      docker run -d \
        --name "${DAP_E2E_DOCKER_CONTAINER}" \
        -v "${project_dir}:${project_dir}" \
        -w "${project_dir}" \
        "${image}" \
        sleep infinity
      ;;
    node)
      docker run -d \
        --name "${DAP_E2E_DOCKER_CONTAINER}" \
        --network host \
        -v "${project_dir}:${project_dir}" \
        -w "${project_dir}" \
        "${image}" \
        sleep infinity
      ;;
    rust)
      docker run -d \
        --name "${DAP_E2E_DOCKER_CONTAINER}" \
        --network host \
        --cap-add SYS_PTRACE \
        --security-opt seccomp=unconfined \
        -v "${project_dir}:${project_dir}" \
        -w "${project_dir}" \
        "${image}" \
        sleep infinity

      docker exec "${DAP_E2E_DOCKER_CONTAINER}" cargo build --manifest-path "${project_dir}/Cargo.toml"
      ;;
    *)
      printf 'unknown DAP E2E docker language: %s\n' "${language}" >&2
      return 1
      ;;
  esac
}

dap_e2e_prepare_compose() {
  local language root project_dir
  if [ "$#" -eq 1 ]; then
    language="elixir"
    project_dir="$1"
  else
    language="$1"
    project_dir="$2"
  fi

  root="$(dap_e2e_repo_root)"

  DAP_E2E_COMPOSE_DIR="${DAP_E2E_RUN_DIR}/compose"
  DAP_E2E_PROJECT_DIR="${project_dir}"
  DAP_E2E_IMAGE="$(dap_e2e_image_tag "${language}")"
  DAP_E2E_NODE="$(dap_e2e_remote_node_name)"
  DAP_E2E_COOKIE="$(dap_e2e_remote_cookie)"
  DAP_E2E_HOSTNAME="$(dap_e2e_remote_hostname)"
  DAP_E2E_REMOTE_NODE="${DAP_E2E_NODE}@${DAP_E2E_HOSTNAME}"
  COMPOSE_PROJECT_NAME="dape2e${DAP_E2E_SAFE_ID}"

  mkdir -p "${DAP_E2E_COMPOSE_DIR}"
  cp "${root}/tests/dap/fixtures/${language}/compose/compose.yaml" "${DAP_E2E_COMPOSE_DIR}/compose.yaml"

  export DAP_E2E_COMPOSE_DIR DAP_E2E_PROJECT_DIR DAP_E2E_IMAGE
  export DAP_E2E_NODE DAP_E2E_COOKIE DAP_E2E_HOSTNAME DAP_E2E_REMOTE_NODE COMPOSE_PROJECT_NAME
}

dap_e2e_start_compose() {
  local language project_dir
  if [ "$#" -eq 1 ]; then
    language="elixir"
    project_dir="$1"
  else
    language="$1"
    project_dir="$2"
  fi

  dap_e2e_prepare_compose "${language}" "${project_dir}"

  docker compose --project-directory "${DAP_E2E_COMPOSE_DIR}" up -d

  case "${language}" in
    elixir)
      local attempt
      # shellcheck disable=SC2034 # The loop only counts attempts.
      for attempt in $(seq 1 60); do
        if docker compose --project-directory "${DAP_E2E_COMPOSE_DIR}" exec -T app epmd -names 2>/dev/null | grep -Fq "name ${DAP_E2E_NODE}"; then
          return 0
        fi
        sleep 1
      done

      docker compose --project-directory "${DAP_E2E_COMPOSE_DIR}" logs app >&3 || true
      return 1
      ;;
    python)
      docker compose --project-directory "${DAP_E2E_COMPOSE_DIR}" exec -T app \
        python -c 'import debugpy'
      ;;
    node)
      docker compose --project-directory "${DAP_E2E_COMPOSE_DIR}" exec -T app \
        test -x /usr/local/bin/js-debug-adapter
      ;;
    rust)
      docker compose --project-directory "${DAP_E2E_COMPOSE_DIR}" exec -T app \
        test -x /usr/local/bin/codelldb
      docker compose --project-directory "${DAP_E2E_COMPOSE_DIR}" exec -T app \
        cargo build --manifest-path "${DAP_E2E_PROJECT_DIR}/Cargo.toml"
      ;;
    *)
      printf 'unknown DAP E2E compose language: %s\n' "${language}" >&2
      return 1
      ;;
  esac
}
