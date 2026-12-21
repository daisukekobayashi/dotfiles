// Canonical fixture keys only: owner/repo or organization/project/repo.
function validTarget(t) {
  const length = t?.provider === "github" ? 2 : t?.provider === "azure" ? 3 : null;
  if (typeof t?.repo !== "string") return false;
  if (t.host !== undefined && t.host !== (t.provider === "github" ? "github.com" : "dev.azure.com")) return false;
  const parts = t.repo.split("/");
  return parts.length === length && parts.every((part) => /^[a-z0-9_-]+$/.test(part));
}

export function select({ provider, target, delegated }, { targets = [], azureDefault }) {
  if (provider !== undefined && !["github", "azure"].includes(provider)) return { status: "conflict" };
  if (!targets.every(validTarget) || (target !== undefined && !validTarget(target)) ||
      (delegated !== undefined && !validTarget(delegated))) {
    return { status: "conflict" };
  }
  const same = (a, b) => a.provider === b.provider && a.repo === b.repo;
  if (target && delegated && !same(target, delegated)) return { status: "conflict" };
  const bound = target ?? delegated;
  if (provider && bound && provider !== bound.provider) return { status: "conflict" };

  const matches = targets.filter((t) => (!provider || t.provider === provider) && (!bound || same(t, bound)));
  if (!matches.length) return { status: targets.length ? "conflict" : "ask" };
  const first = matches[0];
  if (!matches.every((t) => same(t, first))) return { status: "ask" };
  if (first.provider === "azure") {
    if (azureDefault && !same(azureDefault, first)) return { status: "conflict" };
    // Delegation binds the target but cannot choose between distinct Azure remotes.
    if (!target && targets.some((t) => t.provider === "azure" && !same(t, first))) return { status: "ask" };
  }
  return { target: first };
}
