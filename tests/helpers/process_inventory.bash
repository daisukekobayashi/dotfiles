# Sourced via BASH_ENV by the lister under test. Only OS responses are fixed:
# the real lister must collect rows, classify the failures and buffer its output.
if [[ -n "${VERSION_FILE:-}" ]]; then
  printf '%s\n' "${BASH_VERSION}" >"${VERSION_FILE}"
fi

lsof() {
  cat "${INVENTORY}/lsof"
  if [[ -z "${OMIT_SELF:-}" ]]; then
    printf 'p%s\0fcwd\0n/\0\n' "$$"
  fi
  return "${LSOF_STATUS:-0}"
}

ps() {
  local field pid args encoding count=0 failed_field="${LOOKUP_FIELD:-}"
  [[ "$1" != -ww ]] || shift
  [[ $# == 4 && "$1" == -o && "$3" == -p ]] || return 1
  field="$2"
  pid="$4"
  # The ancestor walk reads the lister itself before enumerating fixture PIDs.
  if [[ "${pid}" == "$$" && "${field}" == ppid= ]]; then
    echo 1
    return
  fi
  [[ -f "${INVENTORY}/${pid}.args" ]] || return 1
  [[ "$failed_field" != empty-ppid ]] || failed_field=ppid=
  if [[ "$pid" == "${LOOKUP_PID:-}" && "$field" == "$failed_field" ]]; then
    read -r count <"${INVENTORY}/count"
    count=$((count + 1))
    echo "${count}" >"${INVENTORY}/count"
    if [[ "${count}" == "${FAIL_CALL:-1}" ]]; then
      [[ "$LOOKUP_FIELD" != empty-ppid ]] || return 0
      # ps may print data before failing. That data cannot establish a row.
      echo partial
      return 1
    fi
  fi
  case "${field}" in
    ppid=) echo 1 ;;
    tty=) echo '?' ;;
    lstart=) echo 'Mon Jan  1 00:00:00 2024' ;;
    args=)
      args="${INVENTORY}/${pid}.args"
      case "${LC_ALL:-}" in
        C) encoding=C ;;
        C.UTF-8|en_US.UTF-8) encoding=UTF8 ;;
        *) encoding=default ;;
      esac
      # A changing argv can have a distinct rendering for each reading.
      if [[ -s "$args.$count.$encoding" ]]; then
        args="$args.$count.$encoding"
      elif [[ -f "$args.$encoding" ]]; then
        args="$args.$encoding"
      fi
      cat "$args" ;;
    *) return 1 ;;
  esac
}

kill() {
  [[ "$#" == 2 && "$1" == -0 && "$2" == "${LOOKUP_PID}" && "${LC_ALL:-}" == C ]] || return 2
  case "${LIVENESS}" in
    live) return 0 ;;
    gone) echo 'No such process' >&2 ;;
    eperm) echo 'Operation not permitted' >&2 ;;
    native-gone) builtin kill -0 "$2"; return ;;
    *) return 2 ;;
  esac
  return 1
}
