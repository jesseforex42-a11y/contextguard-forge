import type {
  GateEvaluationResult,
  GateFinding,
  GateVerdict,
  NormalizedIssueContext,
} from "./types";

const TOTAL_RULES = 10;

interface PatternRule {
  ruleId: string;
  category: GateFinding["category"];
  severity: GateFinding["severity"];
  penalty: number;
  title: string;
  patterns: Array<{ label: string; regex: RegExp }>;
  remediation: string;
}

const SECURITY_PATTERN_RULES: PatternRule[] = [
  {
    ruleId: "SEC-01",
    category: "SECURITY",
    severity: "CRITICAL",
    penalty: 35,
    title: "Potential Hardcoded Secret or Credential Detected",
    patterns: [
      { label: "AWS Access Key ID", regex: /\bAKIA[0-9A-Z]{16}\b/ },
      { label: "GitHub Token", regex: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/ },
      { label: "Stripe/API Live Secret", regex: /\b(?:sk_live|rk_live|fc)-[A-Za-z0-9]{16,}\b/ },
      { label: "PEM Private Key Header", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
      {
        label: "Inline Secret Assignment",
        regex:
          /\b(?:api[_-]?key|secret[_-]?key|private[_-]?key|db[_-]?password|access[_-]?token)\s*[:=]\s*["'][A-Za-z0-9+/=_-]{16,}["']/i,
      },
    ],
    remediation:
      "Remove the raw secret immediately, rotate the credential, and inject it via Forge environment variables or a secret manager.",
  },
  {
    ruleId: "SEC-02",
    category: "SECURITY",
    severity: "CRITICAL",
    penalty: 35,
    title: "Authorization or Network Access Control Bypass Pattern",
    patterns: [
      { label: "Auth/RLS Bypass Flag", regex: /\b(?:skipAuth|disableAuth|bypassAuth|disableRls|authDisabled)\s*[:=]\s*true\b/i },
      { label: "Permissive Wildcard CORS + Credentials", regex: /Access-Control-Allow-Origin['"]?\s*[:=]\s*['"]\*['"][\s\S]{0,160}credentials\s*[:=]\s*true/i },
      { label: "Public Admin CIDR 0.0.0.0/0", regex: /\b0\.0\.0\.0\/0\b[\s\S]{0,80}\b(?:admin|ssh|postgres|mysql|redis|internal)\b/i },
      { label: "Unchecked Security Definer", regex: /SECURITY\s+DEFINER(?![\s\S]{0,120}SET\s+search_path)/i },
    ],
    remediation:
      "Restore least-privilege authorization checks, pin explicit allowed origins/CIDRs, and enforce authz verification on wrapped/nested actions.",
  },
  {
    ruleId: "SEC-03",
    category: "SECURITY",
    severity: "HIGH",
    penalty: 22,
    title: "Destructive Schema or Data Mutation Without Safety Guard",
    patterns: [
      { label: "DROP TABLE / DATABASE", regex: /\bDROP\s+(?:TABLE|DATABASE|SCHEMA)\b/i },
      { label: "TRUNCATE TABLE", regex: /\bTRUNCATE\s+TABLE\b/i },
      { label: "Unscoped DELETE FROM", regex: /\bDELETE\s+FROM\s+[a-zA-Z0-9_."`]+\s*(?:;|$|\n)/i },
      { label: "Force Push / Destructive Reset", regex: /\bgit\s+push\s+--force\b|\brm\s+-rf\s+\//i },
    ],
    remediation:
      "Add an explicit WHERE predicate or soft-deprecation migration phase, take a verified snapshot backup, and document a tested rollback script.",
  },
  {
    ruleId: "SEC-04",
    category: "SECURITY",
    severity: "HIGH",
    penalty: 20,
    title: "Code Injection or Unsafe Execution Sink",
    patterns: [
      { label: "Dynamic eval / Function", regex: /\b(?:eval|new\s+Function)\s*\(/ },
      { label: "Raw Shell Interpolation", regex: /\b(?:exec|execSync|spawnSync)\s*\(\s*`[^`]*\$\{/ },
      { label: "Raw HTML Injection Sink", regex: /\bdangerouslySetInnerHTML\b|\binnerHTML\s*=/ },
      { label: "Interpolated SQL Query", regex: /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[\s\S]{0,60}\$\{[^}]+\}/i },
    ],
    remediation:
      "Use parameterized queries, strict allowlists, and safe non-shell APIs (`execFile` with arg arrays or React text escaping).",
  },
  {
    ruleId: "SEC-05",
    category: "SECURITY",
    severity: "HIGH",
    penalty: 18,
    title: "Financial Rounding, Truncation, or Swallowed Error Hazard",
    patterns: [
      { label: "Floating-Point Money Math", regex: /\b(?:parseFloat|Number)\s*\([^)]*(?:amount|price|balance|fee|usd|usdc)/i },
      { label: "Silent Empty Catch Block", regex: /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/ },
      { label: "Truncating Fee/Price Cast", regex: /\.(?:SdkIntTrim|TruncateInt)\s*\(/ },
    ],
    remediation:
      "Use integer minor units or fixed-point decimal math with protocol-favoring ceiling rounding, and propagate or explicitly handle errors.",
  },
];

function redactSnippet(snippet: string): string {
  const compact = snippet.replace(/\s+/g, " ").trim();
  if (compact.length <= 48) {
    return compact.replace(/[A-Za-z0-9]{8,}/g, (m) => `${m.slice(0, 4)}***${m.slice(-2)}`);
  }
  const clipped = compact.slice(0, 48) + "...";
  return clipped.replace(/[A-Za-z0-9]{10,}/g, (m) => `${m.slice(0, 4)}***${m.slice(-2)}`);
}

function isProductionImpacting(ctx: NormalizedIssueContext, combinedText: string): boolean {
  const signalText = `${ctx.issueType} ${ctx.priority} ${ctx.labels.join(" ")} ${ctx.summary} ${combinedText}`.toLowerCase();
  return /\b(?:prod|production|release|deploy|migration|security|hotfix|payment|auth|api|breaking|high|highest|critical|p0|p1)\b/.test(
    signalText
  );
}

/**
 * Deterministic 10-rule ContextGuard evaluator.
 * Runs in <1ms with zero external LLM calls or paid token spend.
 */
export function evaluateReleaseGate(
  ctx: NormalizedIssueContext,
  nowIso: string = new Date().toISOString()
): GateEvaluationResult {
  const findings: GateFinding[] = [];
  const combinedBody = [
    ctx.summary,
    ctx.descriptionText,
    ctx.commentsText,
    ctx.extraText ?? "",
  ]
    .filter(Boolean)
    .join("\n\n");

  // Rules 1-5: Deterministic Security & Hygiene Pattern Scan
  for (const rule of SECURITY_PATTERN_RULES) {
    const matchedLabels: string[] = [];
    for (const pat of rule.patterns) {
      const m = combinedBody.match(pat.regex);
      if (m) {
        const preview = rule.ruleId === "SEC-01" ? redactSnippet(m[0]) : m[0].replace(/\s+/g, " ").trim().slice(0, 60);
        matchedLabels.push(`${pat.label} ("${preview}")`);
      }
    }
    if (matchedLabels.length > 0) {
      findings.push({
        ruleId: rule.ruleId,
        category: rule.category,
        severity: rule.severity,
        penalty: rule.penalty,
        title: rule.title,
        evidence: `Matched: ${matchedLabels.join("; ")}`,
        remediation: rule.remediation,
      });
    }
  }

  // Rule 6 (REL-01): Open Blocking Issues or Incidents in Teamwork Graph / Jira Links
  if (ctx.teamwork.blockingOpenCount > 0) {
    const blockers = ctx.teamwork.entities
      .filter((e) => e.isBlocking)
      .map((e) => `${e.id}${e.status ? ` (${e.status})` : ""}`)
      .slice(0, 5);
    findings.push({
      ruleId: "REL-01",
      category: "RELEASE",
      severity: "HIGH",
      penalty: 18,
      title: "Unresolved Blocking Issue or Active Incident Linked",
      evidence: `${ctx.teamwork.blockingOpenCount} open blocker(s) detected: ${blockers.join(", ") || "linked blocker"}`,
      remediation:
        "Resolve or formally waive all blocking issues and linked incidents before merging or promoting to production.",
    });
  }

  const prodChange = isProductionImpacting(ctx, combinedBody);

  // Rule 7 (REL-02): Rollback / Feature Flag / Mitigation Plan
  const hasRollbackPlan =
    /\b(?:rollback|roll\s*back|revert|feature\s*flag|kill\s*switch|canary|backout|blue[- ]green|downgrade)\b/i.test(
      combinedBody
    );
  if (prodChange && !hasRollbackPlan) {
    findings.push({
      ruleId: "REL-02",
      category: "RELEASE",
      severity: "MEDIUM",
      penalty: 12,
      title: "Missing Rollback or Safe-Degradation Plan",
      evidence:
        "Issue appears production/release-impacting, but neither description, comments, nor extra notes document a rollback, revert, or feature-flag plan.",
      remediation:
        "Add a concise Rollback section specifying how to revert the release or disable the feature flag within 5 minutes.",
    });
  }

  // Rule 8 (REL-03): Verification / Test Evidence
  const hasVerificationEvidence =
    /\b(?:pytest|jest|vitest|go test|forge test|playwright|cypress|unit test|integration test|e2e|verified on staging|qa pass|test pass|passing tests|tested with)\b/i.test(
      combinedBody
    );
  if (!hasVerificationEvidence) {
    findings.push({
      ruleId: "REL-03",
      category: "RELEASE",
      severity: "MEDIUM",
      penalty: 12,
      title: "Missing Automated Test or Live Verification Evidence",
      evidence:
        "No concrete test execution output, automated suite run, or staging QA verification was found on this issue.",
      remediation:
        "Attach actual test command results (unit/integration/e2e) or staging verification evidence before approving.",
    });
  }

  // Rule 9 (TWG-01): Teamwork Graph Cross-App Context Coverage
  const totalLinked =
    ctx.teamwork.linkedIssuesCount +
    ctx.teamwork.linkedConfluenceCount +
    ctx.teamwork.remoteLinksCount +
    ctx.teamwork.twgRelationshipsCount;

  if (totalLinked === 0 || (prodChange && !ctx.teamwork.hasRunbookOrSpec)) {
    findings.push({
      ruleId: "TWG-01",
      category: "TEAMWORK_GRAPH",
      severity: "MEDIUM",
      penalty: 10,
      title: "Incomplete Teamwork Graph Context (Missing Spec / Runbook / PR Link)",
      evidence:
        totalLinked === 0
          ? "Zero linked Confluence pages, Jira relationships, or PR/remote links found in Teamwork Graph."
          : `Found ${totalLinked} linked item(s), but no Confluence design spec, ADR, or runbook link for a production change.`,
      remediation:
        "Link the relevant Confluence design spec/runbook and pull request so Teamwork Graph and Rovo agents can trace full release lineage.",
    });
  }

  // Rule 10 (TWG-02): Acceptance Criteria & Ambiguity Hygiene
  const trimmedDesc = ctx.descriptionText.trim();
  const unresolvedMarkers = combinedBody.match(/\b(?:TODO|TBD|FIXME|XXX)\b/g) ?? [];
  const hasAcceptanceCriteria = /\b(?:acceptance criteria|given\b[\s\S]{0,60}\bwhen\b|definition of done|expected behavior|requirements)\b/i.test(
    combinedBody
  );
  if (trimmedDesc.length < 40 || unresolvedMarkers.length > 0 || !hasAcceptanceCriteria) {
    const reasons: string[] = [];
    if (trimmedDesc.length < 40) reasons.push(`description is only ${trimmedDesc.length} chars`);
    if (unresolvedMarkers.length > 0)
      reasons.push(`${unresolvedMarkers.length} unresolved marker(s) (${[...new Set(unresolvedMarkers)].join(", ")})`);
    if (!hasAcceptanceCriteria) reasons.push("no explicit Acceptance Criteria section");

    findings.push({
      ruleId: "TWG-02",
      category: "TEAMWORK_GRAPH",
      severity: "LOW",
      penalty: 6,
      title: "Incomplete Specification or Unresolved TODO/TBD Markers",
      evidence: reasons.join("; "),
      remediation:
        "Resolve all TODO/TBD placeholders and add clear Acceptance Criteria so reviewers and Rovo can validate completion unambiguously.",
    });
  }

  const totalPenalty = findings.reduce((sum, f) => sum + f.penalty, 0);
  const score = Math.max(0, Math.min(100, 100 - totalPenalty));

  const blockerCount = findings.filter(
    (f) => f.severity === "CRITICAL" || f.severity === "HIGH"
  ).length;
  const warningCount = findings.length - blockerCount;

  let verdict: GateVerdict = "PASS";
  if (blockerCount > 0 || score < 60) {
    verdict = "BLOCK";
  } else if (score < 85 || warningCount > 0) {
    verdict = "WARN";
  }

  const summaryLine =
    verdict === "PASS"
      ? `${ctx.issueKey} passed ContextGuard (${score}/100, 0 blockers, ${totalLinked} linked Teamwork Graph context items).`
      : `${ctx.issueKey} scored ${score}/100 (${verdict}): ${blockerCount} blocker(s), ${warningCount} warning(s) across ${TOTAL_RULES} deterministic checks.`;

  return {
    issueKey: ctx.issueKey,
    evaluatedAt: nowIso,
    score,
    verdict,
    blockerCount,
    warningCount,
    rulesEvaluated: TOTAL_RULES,
    findings,
    teamworkSummary: {
      source: ctx.teamwork.source,
      totalLinkedEntities: totalLinked,
      linkedConfluenceCount: ctx.teamwork.linkedConfluenceCount,
      blockingOpenCount: ctx.teamwork.blockingOpenCount,
      hasRunbookOrSpec: ctx.teamwork.hasRunbookOrSpec,
    },
    summaryLine,
  };
}
