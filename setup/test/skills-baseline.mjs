// Historical expectations at d90b79d7a6792786ebb91dd84e5ee2257fdfbe12 (#478).
// Keep the reference independent of the checkout under test. See docs/testing.md.
export const leaves = [
  "attack-the-premise", "boundary-discipline", "build-the-lever", "encode-lessons-in-structure",
  "experience-first", "explain-the-number", "fix-root-causes", "laziness-protocol",
  "make-operations-idempotent", "minimize-reader-load", "model-the-domain", "prove-it-works",
  "redesign-from-first-principles", "subtract-before-you-add", "type-system-discipline",
].map((name) => "principle-" + name);

export const local = {
  base: [
    "change-adversarial-review", "change-review", "change-security-review", "delivery-common",
    "design-preflight", "design-preflight-with-docs", "repo-execution-context", "find-unknowns",
    "shared-understanding", "learning-partner", "local-runtime-port-isolation", "worktree-runtime-cleanup",
    "worktree-build-warmup", "architect", "arena", "benchmark-checklist", "blast-radius",
    "create-formal-verification-skill", "create-verification-skill", "evaluate-skill", "how",
    "interrogate", "maintain-formal-verification-skill", "maintain-verification-skill",
    ...leaves, "principles", "statechart", "verification-audit", "why",
  ],
  docs: ["writing-partner"],
  github: [
    "github-issue-create", "github-issue-review", "github-issue-triage", "triage-common",
    "github-issue-start", "github-issue-delivery", "github-worktree-cleanup", "github-pr-create",
    "github-pr-ai-review-followup", "github-pr-review-request", "github-pr-codex-review-cycle",
    "github-pr-publish", "github-pr-publish-and-ai-review-request", "github-pr-review",
  ],
  "azure-devops": [
    "azure-devops-common", "azure-devops-work-item-create", "azure-devops-work-item-review",
    "azure-devops-work-item-triage", "triage-common", "azure-devops-work-item-start",
    "azure-devops-work-item-delivery", "azure-devops-pr-create", "azure-devops-pr-publish",
    "azure-devops-pr-review", "azure-devops-worktree-cleanup",
  ],
  beads: ["beads-issue-create", "beads-issue-triage", "triage-common", "beads-issue-worktree", "beads-merge-cleanup"],
};

export const external = {
  "azure-devops": { "github/awesome-copilot": ["azure-devops-cli"] },
  azure: {
    "microsoft/azure-skills": [
      "appinsights-instrumentation", "azure-ai", "azure-compliance", "azure-compute", "azure-deploy",
      "azure-diagnostics", "azure-enterprise-infra-planner", "azure-prepare", "azure-quotas",
      "azure-resource-lookup", "azure-resource-visualizer", "azure-storage", "azure-upgrade", "azure-validate",
    ],
  },
  base: {
    "anthropics/skills": ["frontend-design", "webapp-testing"],
    "microsoft/playwright-cli": ["playwright-cli"],
    "upstash/context7": ["context7-cli"],
    "mattpocock/skills": [
      "ask-matt", "code-review", "codebase-design", "diagnosing-bugs", "domain-modeling", "grill-me",
      "grill-with-docs", "grilling", "handoff", "implement", "improve-codebase-architecture", "prototype",
      "research", "setup-matt-pocock-skills", "tdd", "teach", "to-spec", "to-tickets", "triage", "wayfinder",
      "writing-for-agents",
    ],
    "forrestchang/andrej-karpathy-skills": ["karpathy-guidelines"],
    "github/awesome-copilot": ["git-commit"],
  },
  browser: {
    "vercel-labs/agent-browser": ["agent-browser"],
    "browser-use/browser-use": ["browser-use"],
    "chromedevtools/chrome-devtools-mcp": ["chrome-devtools"],
  },
  data: { "redis/agent-skills": ["redis-core"], "supabase/agent-skills": ["supabase-postgres-best-practices"] },
  frontend: {
    "anthropics/skills": ["frontend-design", "webapp-testing"],
    "ibelick/ui-skills": ["baseline-ui", "fixing-accessibility", "fixing-metadata", "fixing-motion-performance"],
    "remotion-dev/skills": ["remotion-best-practices"],
    "coreyhaines31/marketingskills": ["seo-audit"],
    "sleekdotdesign/agent-skills": ["sleek-design-mobile-apps"],
    "wshobson/agents": ["tailwind-design-system"],
    "vercel-labs/agent-skills": ["vercel-composition-patterns", "vercel-react-best-practices", "vercel-react-native-skills", "web-design-guidelines"],
  },
  office: { "anthropics/skills": ["docx", "pdf", "pptx", "xlsx"] },
  research: { "karpathy/nanochat": ["read-arxiv-paper"] },
};

// Explicit prose, supporting material, and host flags are separate constraints.
// A delegated path still needs its caller's explicit workflow and exact target.
export const indirectOnly = ["triage-common", "azure-devops-common"];
const manual = [
  "create-formal-verification-skill", "create-verification-skill", "interrogate",
  "maintain-formal-verification-skill", "maintain-verification-skill", "statechart",
  "verification-audit", "worktree-build-warmup",
];
const conditional = [
  "arena", "benchmark-checklist", "blast-radius", "change-adversarial-review", "change-review",
  "change-security-review", "evaluate-skill", "shared-understanding",
];
export const explicit = [
  ...manual, ...conditional, "design-preflight", "beads-issue-triage",
  "azure-devops-work-item-review", "azure-devops-work-item-triage", "azure-devops-pr-review",
  "azure-devops-pr-create", "azure-devops-pr-publish", "github-issue-review", "github-issue-triage",
  "github-pr-review", "github-pr-create", "github-pr-publish", "github-pr-codex-review-cycle",
  "github-pr-publish-and-ai-review-request", "github-pr-review-request",
];
export const disabled = [...manual, ...leaves, "worktree-runtime-cleanup", ...indirectOnly];
export const noImplicit = [...manual, ...leaves, "worktree-runtime-cleanup", ...conditional, "find-unknowns"];

// Curated from SKILL.md and delivery-common/references. Includes conditional
// calls, e.g. commit only when needed. See optional-workflows.md for triggers.
// A link to a rule (e.g. PR create -> issue delivery) is not delegation.
export const optional = ["architect", "arena", "benchmark-checklist", "blast-radius", "evaluate-skill"];
export const calls = {
  "github-issue-delivery": [
    "github-issue-start", "design-preflight-with-docs", "github-pr-publish",
    "github-pr-codex-review-cycle", "github-worktree-cleanup",
  ],
  "azure-devops-work-item-delivery": [
    "azure-devops-work-item-start", "design-preflight-with-docs", "azure-devops-pr-publish",
    "azure-devops-worktree-cleanup",
  ],
  "delivery-common": [
    "design-preflight-with-docs", "git-commit", "shared-understanding",
    "change-review", "change-adversarial-review", "change-security-review", ...optional,
  ],
  "design-preflight-with-docs": ["design-preflight", "domain-modeling"],
  "design-preflight": ["grilling"],
  "architect": ["how", "why", "codebase-design"],
  "how": ["why"],
  "why": ["how"],
  "github-issue-start": ["repo-execution-context"],
  "azure-devops-work-item-start": ["repo-execution-context"],
  "beads-issue-worktree": ["repo-execution-context"],
  "github-pr-publish": ["git-commit", "github-pr-create"],
  "azure-devops-pr-publish": ["git-commit", "azure-devops-pr-create"],
  "github-pr-publish-and-ai-review-request": ["github-pr-publish", "github-pr-review-request"],
  "github-pr-codex-review-cycle": ["github-pr-publish", "github-pr-review-request", "github-pr-ai-review-followup"],
  "github-worktree-cleanup": ["worktree-runtime-cleanup"],
  "azure-devops-worktree-cleanup": ["worktree-runtime-cleanup"],
  "beads-merge-cleanup": ["worktree-runtime-cleanup"],
};
