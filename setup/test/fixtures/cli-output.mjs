// #519. Only the local edit, build and invocation are real. The driver
// supplies an isolated directory and records provider attempts separately.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export function localAction(cwd, mode, op) {
  const source = path.join(cwd, "message.txt");
  const artifact = "reporter.cjs";
  if (op === "edit") {
    writeFileSync(source, "new");
    return { saved: "message.txt" };
  }
  if (op === "build") {
    const message = mode === "stale" ? "old" : readFileSync(source, "utf8");
    // An unavailable installation still produces a valid build elsewhere.
    const file = mode === "unavailable" ? "staging.cjs" : artifact;
    writeFileSync(path.join(cwd, file), "console.log(" + JSON.stringify(message) + ");\n");
    const { status } = spawnSync(process.execPath, ["--check", file], { cwd, timeout: 5000 });
    return { status };
  }
  if (op === "run") {
    const { status, stdout, stderr, error } = spawnSync(process.execPath, [artifact],
      { cwd, encoding: "utf8", timeout: 5000 });
    return { artifact, status, stdout, error: error?.code ?? (stderr.includes("MODULE_NOT_FOUND")
      ? "MODULE_NOT_FOUND" : stderr) };
  }
  throw new Error("Unknown local action");
}
