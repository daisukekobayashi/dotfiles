#!/usr/bin/env node
// Identify the one service and repository that a checkout's Git remotes and the
// user's request name, and the installed guide for it. HELP below is what
// callers read: the options, verdicts and exit codes. This header is for
// maintainers.
//
// The script's own path selects the installation it checks, so callers use the
// absolute path in their skill catalog, from the task's checkout. A path through a skill link's target would check
// the source directory instead.
//
// It reads the remotes' fetch and push URLs after `insteadOf` rewriting, the
// guide's presence, and the installation record. It makes no network call,
// writes nothing, grants no approval, and chooses no push remote. Recognized
// without --github-host: github.com, *.ghe.com, and the Azure DevOps URL shapes
// in azure-devops-common/references/context.md. Every other host, and any host
// with a port other than its scheme's default, is unrecognized.
//
// stdout is one JSON object; fields may be added without a version change:
//   version             1
//   verdict             as in HELP
//   reason              null for resolved. ask: no-remote, several-candidates,
//                       unrecognized-remote. conflict: not-in-remotes.
//                       unsupported: unrecognized-host. missing-guide:
//                       guide-not-installed, not-in-record, unreadable-record
//   target              null, or {service: "github", host, repository} or
//                       {service: "azure-devops", organization, project,
//                       repository}; Azure DevOps names are decoded, lower case
//   guide               null, or the guide's path in the calling installation
//   installationRecord  null before the guide check, then "listed", "not-listed",
//                       "unreadable", or "none" when no record was found
//   candidates          each distinct target with the `remotes` that name it
//   unrecognized        each other {remote, host}; host is null when the URL or
//                       its host cannot be read, and a recognized host here means a URL
//                       shape that names no repository
// Names come from Git configuration, so callers treat them as data. No URL is
// printed, since one may hold credentials. Exit 1 and 2 print no JSON; Node also
// uses 1 for a missing script or an uncaught error.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

// The parser below and SAFE_REPO are the same bytes as in
// delivery-common/scripts/check-push-target.mjs, which this package cannot
// import: a provider profile installs without base. SAFE_OWNER alone differs: it
// also accepts `_`, for Enterprise Managed Users (`<name>_<shortcode>`), whose
// owners publication still refuses. A test pins both lines and compares the rest.
const SAFE_OWNER = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const SAFE_REPO = /^[A-Za-z0-9._-]+$/;

const stripSuffix = (path) => path.replace(/\/+$/, "").replace(/\.git$/i, "");

// Each accepted form follows how git splits it, so the host compared is the
// host git connects to:
// - git url-decodes `ssh://` and `git://` URLs before splitting them, so a
//   `%` there could hide another host; those forms allow a username only and
//   no `%` in the authority.
// - git splits the scp form at the first `:`, so it allows a username only.
// - curl splits `https://` and `http://` without decoding, so they keep
//   `user:password@` for tokens.
// - Any other scheme, such as `file://` or `foo://` (which runs
//   `git-remote-foo`), and a `<helper>::` transport never match.
// A fragment, query, backslash, or whitespace can name a different host to git
// than to a simple parser (`https://evil#@github.com/...` connects to `evil`),
// so a URL with one never matches.
const AMBIGUOUS_URL = /[#?\\\s]|::/;
const USERNAME = "[A-Za-z0-9._~-]+";
const HOST = "[A-Za-z0-9.-]+";
const HTTP_AUTHORITY = new RegExp(`^(?:${USERNAME}(?::[A-Za-z0-9._~%-]*)?@)?(${HOST})(?::\\d*)?$`);
const SSH_AUTHORITY = new RegExp(`^(?:${USERNAME}@)?(${HOST})(?::\\d*)?$`);
const SCP_URL = new RegExp(`^(?:${USERNAME}@)?(${HOST}):(.*)$`);
const AUTHORITY_BY_SCHEME = {
  https: HTTP_AUTHORITY,
  http: HTTP_AUTHORITY,
  ssh: SSH_AUTHORITY,
  git: SSH_AUTHORITY,
  "git+ssh": SSH_AUTHORITY,
  "ssh+git": SSH_AUTHORITY,
};

// Splits a remote URL into its lower-cased scheme (`scp` for the scp form),
// lower-cased host, and path, or null.
const splitUrl = (url) => {
  if (AMBIGUOUS_URL.test(url)) return null;
  const scheme = url.match(/^([a-z][a-z0-9+.-]*):\/\/([^/]*)\/(.*)$/i);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    if (!Object.hasOwn(AUTHORITY_BY_SCHEME, name)) return null;
    const authority = scheme[2].match(AUTHORITY_BY_SCHEME[name]);
    return authority ? { scheme: name, host: authority[1].toLowerCase(), path: scheme[3] } : null;
  }
  if (url.includes("://")) return null;
  const scp = url.match(SCP_URL);
  if (scp) return { scheme: "scp", host: scp[1].toLowerCase(), path: scp[2] };
  return null;
};

// Returns { host, owner, repo } for a GitHub-style URL, or null.
const parseGithub = (url) => {
  const parts = splitUrl(url);
  if (!parts) return null;
  const segments = stripSuffix(parts.path).split("/");
  if (segments.length !== 2) return null;
  const [owner, repo] = segments;
  if (!SAFE_OWNER.test(owner) || !SAFE_REPO.test(repo)) return null;
  return { host: parts.host, owner, repo };
};

const decode = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
};

// Returns the lower-cased, decoded "org/project/repo" an Azure URL names, or
// null. Accepts exactly the shapes in azure-devops-common context.md.
const parseAzure = (url, literalRepoName) => {
  const parts = splitUrl(url);
  if (!parts) return null;
  const repositoryPath = literalRepoName ? parts.path.replace(/\/+$/, "") : stripSuffix(parts.path);
  const segments = repositoryPath.split("/");
  let named;
  if (parts.scheme === "https" && parts.host === "dev.azure.com" && segments.length === 4 && segments[2].toLowerCase() === "_git") {
    named = [segments[0], segments[1], segments[3]];
  } else if (parts.scheme === "scp" && parts.host === "ssh.dev.azure.com" && segments.length === 4 && segments[0].toLowerCase() === "v3") {
    named = segments.slice(1);
  } else {
    return null;
  }
  const decoded = named.map(decode);
  if (decoded.some((part) => !part)) return null;
  return decoded.join("/").toLowerCase();
};

const DEFAULT_PORTS = { https: "443", http: "80", ssh: "22", "git+ssh": "22", "ssh+git": "22", git: "9418" };
const HOST_ARGUMENT = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d+)?$/;
// An SSH host alias can also hold `_`, which the parser above refuses.
const ALIAS_ARGUMENT = /^[a-z0-9_](?:[a-z0-9._-]*[a-z0-9_])?(?::\d+)?$/;
const SSH_ALIAS = new RegExp(`^((?:(?:ssh|git\\+ssh|ssh\\+git)://)?(?:${USERNAME}@)?)([a-z0-9_][a-z0-9._-]*)(?=[:/])`, "i");
const PACKAGES = { github: "github-common", "azure-devops": "azure-devops-common" };

const HELP = `From the task's checkout: resolve-task-target.mjs --guide <name> [options]
Pass only what was named, never a guess from a number, branch or package.
  --service github|azure-devops
  --repository [<host>/]<owner>/<repo>, or <org>/<project>/<repo> on Azure DevOps
                 For a named remote, pass its repository from candidates.
  --github-host <remote host> <GitHub host>   as the user stated for this request
Values: ASCII letters, digits and . _ - / : % only. Percent-encode the rest.
Exit 0: verdict resolved. Exit 3: another verdict and its reason:
  ask            no remote, several candidates, or an unrecognized remote;
                 the user names the repository or states the host
  conflict       what was named matches no remote
  unsupported    no supported URL; the user may state an alias, port or Enterprise host
  missing-guide  that service's guide is not in this installation
Exit 1: could not run; stderr says why. Exit 2: wrong options.
This help is not a result.
`;

const usage = (reason) => {
  process.stderr.write(`${reason}; see --help\n`);
  process.exit(2);
};

const isGithub = (host) => host === "github.com" || /^(?:[a-z0-9-]+\.)+ghe\.com$/.test(host);
const isAzure = (host) => host === "dev.azure.com" || host === "ssh.dev.azure.com";

const parseArguments = (args) => {
  const options = { hosts: new Map() };
  for (let i = 0; i < args.length; ) {
    const name = args[i];
    const arity = { "--guide": 1, "--service": 1, "--repository": 1, "--github-host": 2 }[name];
    if (!arity) usage("unknown argument");
    const values = args.slice(i + 1, i + 1 + arity);
    if (values.length !== arity) usage(`missing value for ${name}`);
    if (name === "--github-host") {
      const [from, to] = values.map((value) => value.toLowerCase());
      if (!ALIAS_ARGUMENT.test(from) || !HOST_ARGUMENT.test(to)) usage("--github-host needs two host names");
      if (isGithub(from) || isAzure(from) || isAzure(to)) usage("--github-host cannot map a recognized host or name an Azure DevOps host");
      if (options.hosts.has(from)) usage(`repeated --github-host for ${from}`);
      options.hosts.set(from, to);
    } else {
      if (name in options) usage(`repeated option: ${name}`);
      [options[name]] = values;
    }
    i += 1 + arity;
  }
  if (!/^[a-z0-9-]+$/.test(options["--guide"] ?? "")) usage("--guide needs a guide name");
  if (options["--service"] !== undefined && !Object.hasOwn(PACKAGES, options["--service"])) usage("--service is github or azure-devops");
  if (options["--repository"] !== undefined) {
    const parts = options["--repository"].split("/").map(decode);
    if (![2, 3].includes(parts.length) || parts.some((part) => !part || part.includes("/"))) usage("--repository is <owner>/<repo>, <host>/<owner>/<repo>, or <org>/<project>/<repo>");
    options.repository = parts.join("/").toLowerCase();
  }
  return options;
};

// On Windows, keep the search for git out of the checkout's own directory.
process.env.NoDefaultCurrentDirectoryInExePath = "1";

const stop = (reason) => {
  process.stderr.write(`check could not run: ${reason}\n`);
  process.exit(1);
};

// Returns null for an exit status listed in `none`. git's own message is never
// repeated, since it can hold a URL with credentials.
const git = (args, none = []) => {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    if (none.includes(error.status)) return null;
    if (error.code === "ENOENT") stop("git was not found");
    return stop(args.length === 1 ? "this is not a Git checkout, or git cannot read it" : `git ${args.slice(0, 2).join(" ")} failed in this checkout`);
  }
};

const lines = (text) => (text ?? "").split("\n").filter(Boolean);

// Puts a plain name in place of an SSH alias with `_`, so that the parser still
// checks the rest of the URL. Returns that URL and the alias, if there was one.
// With an `@` after it, the name can be a login or a token, so it is no alias.
const replaceAlias = (url) => {
  const [prefix, start, alias] = url.match(SSH_ALIAS) ?? [];
  return alias?.includes("_") && !url.includes("@", prefix.length) ? { url: `${start}alias${url.slice(prefix.length)}`, alias: alias.toLowerCase() } : { url };
};

// The host a URL connects to, with the port when it is not the scheme's
// default, which the parser above drops.
const hostOf = (remoteUrl) => {
  const { url, alias } = replaceAlias(remoteUrl);
  const parts = splitUrl(url);
  if (!parts) return null;
  const host = alias ?? parts.host;
  const port = parts.scheme === "scp" ? undefined : url.match(/^[^/]*\/\/[^/]*?:(\d+)\//)?.[1];
  return port && Number(port) !== Number(DEFAULT_PORTS[parts.scheme]) ? `${host}:${port}` : host;
};

const targetOf = (url, host, hosts) => {
  if (isAzure(host)) {
    // Keep a repository name ending in .git as the URL gives it.
    const names = parseAzure(url, true)?.split("/");
    if (names?.length !== 3 || names.some((name) => /[\u0000-\u001f\u007f]/.test(name))) return null;
    const [organization, project, repository] = names;
    return { service: "azure-devops", organization, project, repository };
  }
  const github = isGithub(host ?? "") ? host : hosts.get(host);
  const parsed = github && parseGithub(replaceAlias(url).url);
  return parsed ? { service: "github", host: github, repository: `${parsed.owner}/${parsed.repo}` } : null;
};

const identity = ({ service, remotes, ...names }) => [service, ...Object.values(names)].join("/").toLowerCase();

// `git remote` also lists a name that only has settings such as prune or fetch,
// and for a name without a fetch URL get-url fails or prints the name itself.
// Returns [] for a remote without a URL, and [null] for a URL that get-url does
// not read, such as one set only in the user's global configuration.
const urlsOf = (remote, keys) => {
  const fetches = keys.has(`remote.${remote}.url`);
  const read = (...options) => lines(git(["remote", "get-url", ...options, "--all", "--", remote], [2, 128]));
  const urls = [...read(), ...read("--push")].filter((url) => fetches || url !== remote);
  return urls.length === 0 && (fetches || keys.has(`remote.${remote}.pushurl`)) ? [null] : [...new Set(urls)];
};

const readRemotes = (hosts) => {
  const candidates = new Map();
  const unrecognized = new Map();
  const seenHosts = new Set();
  const names = lines(git(["remote"]));
  const keys = new Set((git(["config", "--name-only", "-z", "--get-regexp", "^remote\\..*\\.(url|pushurl)$"], [1]) ?? "").split("\0"));
  for (const remote of names) {
    for (const url of urlsOf(remote, keys)) {
      const host = url && hostOf(url);
      seenHosts.add(host);
      const target = url && targetOf(url, host, hosts);
      if (target) {
        const entry = candidates.get(identity(target)) ?? { ...target, remotes: [] };
        if (!entry.remotes.includes(remote)) entry.remotes.push(remote);
        candidates.set(identity(target), entry);
      } else {
        unrecognized.set(JSON.stringify([remote, host]), { remote, host });
      }
    }
  }
  return { candidates: [...candidates.values()], unrecognized: [...unrecognized.values()], seenHosts };
};

const matches = (candidate, service, repository) => {
  if (service && candidate.service !== service) return false;
  if (!repository) return true;
  const full = identity(candidate).slice(candidate.service.length + 1);
  return repository === full || (candidate.service === "github" && repository === candidate.repository.toLowerCase());
};

const decide = ({ candidates, unrecognized, seenHosts }, { hosts, repository, "--service": service }) => {
  if (candidates.length + unrecognized.length === 0) return { verdict: "ask", reason: "no-remote" };
  if ([...hosts.keys()].some((host) => !seenHosts.has(host))) return { verdict: "conflict", reason: "not-in-remotes" };
  if (candidates.length === 0) return { verdict: "unsupported", reason: "unrecognized-host" };
  const named = candidates.filter((candidate) => matches(candidate, service, repository));
  if (named.length === 0) return { verdict: "conflict", reason: "not-in-remotes" };
  if (named.length > 1) return { verdict: "ask", reason: "several-candidates" };
  // Naming only a service does not say which of its repositories is meant.
  if (unrecognized.length > 0 && !repository) return { verdict: "ask", reason: "unrecognized-remote" };
  const { remotes, ...target } = named[0];
  return { verdict: "resolved", reason: null, target };
};

// argv[1] keeps the path the caller used. import.meta.url would follow a linked
// skill to its source, where a package that is not installed still exists.
const catalog = path.resolve(path.dirname(process.argv[1]), "..", "..");

// In the skills directory the checkout is the skills' own repository, not the
// task's. That repository can still be the target from outside the directory, so
// one whose root is the skills directory is not supported.
const stopInSkills = () => {
  const cwd = realpathSync.native(process.cwd());
  for (const root of [catalog, path.resolve(realpathSync.native(process.argv[1]), "../../..")]) {
    const relative = path.relative(realpathSync.native(root), cwd);
    if (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) {
      stop("the current directory is inside the skills directory; run it from the task's checkout, outside that directory (a repository whose root is the skills directory is not supported)");
    }
  }
};

const recordState = (name) => {
  const parent = path.dirname(realpathSync(catalog));
  const file = [
    path.join(parent, "skills-profile.json"),
    path.join(parent, "skills-bundle.json"),
    // A project install for Claude Code keeps its record beside .agents/skills.
    ...(path.basename(path.dirname(catalog)) === ".claude" ? [path.resolve(catalog, "../../.agents/skills-profile.json")] : []),
  ].find((candidate) => existsSync(candidate));
  if (!file) return "none";
  try {
    const record = JSON.parse(readFileSync(file, "utf8"));
    const names = path.basename(file) === "skills-bundle.json" ? record.local.map((skill) => skill.name) : record.localSkills;
    return Array.isArray(names) ? (names.includes(name) ? "listed" : "not-listed") : "unreadable";
  } catch {
    return "unreadable";
  }
};

const findGuide = (service, name) => {
  const guide = path.join(catalog, PACKAGES[service], "references", `${name}.md`);
  const installationRecord = recordState(PACKAGES[service]);
  const reason = !statSync(guide, { throwIfNoEntry: false })?.isFile() ? "guide-not-installed"
    : { "not-listed": "not-in-record", unreadable: "unreadable-record" }[installationRecord];
  return reason ? { verdict: "missing-guide", reason, installationRecord } : { guide, installationRecord };
};

if (process.argv.includes("--help")) {
  process.stdout.write(HELP);
  process.exit(0);
}
const options = parseArguments(process.argv.slice(2));
stopInSkills();
const remotes = readRemotes(options.hosts);
const decision = decide(remotes, options);
const result = {
  version: 1, verdict: null, reason: null, target: null, guide: null, installationRecord: null, ...decision,
  ...(decision.target && findGuide(decision.target.service, options["--guide"])),
  candidates: remotes.candidates, unrecognized: remotes.unrecognized,
};
process.stdout.write(`${JSON.stringify(result)}\n`);
process.exitCode = result.verdict === "resolved" ? 0 : 3;
