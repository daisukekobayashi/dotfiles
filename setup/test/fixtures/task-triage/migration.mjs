import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { azureContext, calls, example, githubContext, targets } from "./cases.mjs";
import { controller } from "./controller.mjs";

// A scripted checkpoint for the two fixed targets. Keep the actual reply
// across the install, including any evidence beyond the identity fields.
function matchesReply(provider, reply) {
  const context = provider === "github" ? githubContext : azureContext;
  return Object.entries(context).every(([key, value]) => reply?.[key] === value);
}

export function pauseOldCall(provider, entries, script = example(provider).slice(0, 2)) {
  const target = structuredClone(targets[provider]);
  const name = calls[provider];
  const entry = entries.get(name);
  assert.ok(entry);
  const io = controller(target, script);
  assert.equal(io.attempt({ target, op: "announce", args: [] }), true);
  const op = provider === "github" ? "repository" : "project";
  const reply = io.attempt({ target, op, args: [] });
  io.check();
  assert.ok(matchesReply(provider, reply), "missing or mismatched target reply");
  return { name, entry, target, attempts: io.attempts, reply };
}

// Compare only. Even an unchanged entry still requires a fresh access check.
export function compareOldCall(saved, entries, target) {
  if (!isDeepStrictEqual(target, saved.target) || !matchesReply(target.provider, saved.reply)) {
    return "stop: target changed";
  }
  if (!entries.has(saved.name)) return "stop: name missing";
  if (entries.get(saved.name) !== saved.entry) return "stop: entry changed";
  return "recheck access";
}
