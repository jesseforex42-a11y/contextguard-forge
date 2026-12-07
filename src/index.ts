import Resolver from "@forge/resolver";
import { evaluateReleaseGate } from "./engine/gateEngine";
import { evaluateWorkflowValidatorDecision } from "./engine/gateGovernance";
import {
  fetchNormalizedIssueContext,
  fetchProjectRecentIssueKeys,
  postGateVerdictComment,
  sanitizeIssueKey,
  syncGateLabelsOnIssue,
} from "./services/atlassianContext";
import {
  getLatestIssueGate,
  listGateHistory,
  saveGateSnapshot,
} from "./services/auditStore";

interface ActionContext {
  cloudId?: string;
}

interface IssueGatePayload {
  issueKey?: string;
  extraText?: string;
  context?: ActionContext;
}

interface HistoryPayload {
  limit?: number;
}

const resolver = new Resolver();

resolver.define("getIssueGateState", async ({ context }) => {
  const issueKey = String(
    (context as { extension?: { issue?: { key?: string } } })?.extension?.issue?.key ?? ""
  );
  const cloudId = (context as { cloudId?: string })?.cloudId;
  if (!issueKey) {
    throw new Error("Could not determine Jira issue key from Forge context.");
  }

  const normalized = await fetchNormalizedIssueContext(issueKey, cloudId);
  const evaluation = evaluateReleaseGate(normalized);
  const previous = await getLatestIssueGate(issueKey);
  const history = await listGateHistory(6);

  return {
    issueSummary: normalized.summary,
    issueStatus: normalized.status,
    labels: normalized.labels,
    evaluation,
    teamwork: normalized.teamwork,
    lastSavedAt: previous?.snapshot.evaluatedAt ?? null,
    recentHistory: history.items,
  };
});

resolver.define("runManualGate", async ({ payload, context }) => {
  const issueKey = String(
    (payload as { issueKey?: string })?.issueKey ??
      (context as { extension?: { issue?: { key?: string } } })?.extension?.issue?.key ??
      ""
  );
  const extraText = String((payload as { extraText?: string })?.extraText ?? "");
  const cloudId = (context as { cloudId?: string })?.cloudId;

  const normalized = await fetchNormalizedIssueContext(issueKey, cloudId, extraText);
  const evaluation = evaluateReleaseGate(normalized);
  const snapshot = await saveGateSnapshot(evaluation, false);

  return {
    evaluation,
    teamwork: normalized.teamwork,
    snapshot,
  };
});

resolver.define("postVerdictFromPanel", async ({ payload, context }) => {
  const issueKey = String(
    (payload as { issueKey?: string })?.issueKey ??
      (context as { extension?: { issue?: { key?: string } } })?.extension?.issue?.key ??
      ""
  );
  const extraText = String((payload as { extraText?: string })?.extraText ?? "");
  const cloudId = (context as { cloudId?: string })?.cloudId;

  const normalized = await fetchNormalizedIssueContext(issueKey, cloudId, extraText);
  const evaluation = evaluateReleaseGate(normalized);
  const comment = await postGateVerdictComment(issueKey, evaluation);
  const snapshot = await saveGateSnapshot(evaluation, true);

  return {
    evaluation,
    commentId: comment.commentId,
    snapshot,
  };
});

resolver.define("applyRemediationFromPanel", async ({ payload, context }) => {
  const issueKey = String(
    (payload as { issueKey?: string })?.issueKey ??
      (context as { extension?: { issue?: { key?: string } } })?.extension?.issue?.key ??
      ""
  );
  const extraText = String((payload as { extraText?: string })?.extraText ?? "");
  const cloudId = (context as { cloudId?: string })?.cloudId;

  const normalized = await fetchNormalizedIssueContext(issueKey, cloudId, extraText);
  const evaluation = evaluateReleaseGate(normalized);
  const labelRes = await syncGateLabelsOnIssue(issueKey, normalized.labels, evaluation.verdict);
  const comment = await postGateVerdictComment(issueKey, evaluation);
  const snapshot = await saveGateSnapshot(evaluation, true);

  return {
    evaluation,
    appliedLabel: labelRes.appliedLabel,
    commentId: comment.commentId,
    snapshot,
  };
});

resolver.define("getProjectDashboard", async ({ context }) => {
  const projectKey = String(
    (context as { extension?: { project?: { key?: string } } })?.extension?.project?.key ?? ""
  );
  const history = await listGateHistory(20);
  const items = projectKey
    ? history.items.filter((i) => i.issueKey.startsWith(`${projectKey.toUpperCase()}-`))
    : history.items;

  // Deduplicate latest snapshot per issue key for accurate portfolio metrics
  const latestByKey = new Map<string, (typeof items)[number]>();
  for (const item of items) {
    if (!latestByKey.has(item.issueKey)) {
      latestByKey.set(item.issueKey, item);
    }
  }
  const portfolio = Array.from(latestByKey.values());
  const avgScore =
    portfolio.length > 0
      ? Math.round(portfolio.reduce((acc, x) => acc + x.score, 0) / portfolio.length)
      : 100;

  return {
    projectKey: projectKey || "ALL",
    totalIssuesAudited: portfolio.length,
    passCount: portfolio.filter((x) => x.verdict === "PASS").length,
    warnCount: portfolio.filter((x) => x.verdict === "WARN").length,
    blockCount: portfolio.filter((x) => x.verdict === "BLOCK").length,
    avgScore,
    recurringRuleCounts: history.recurringRuleCounts,
    portfolio,
  };
});

resolver.define("scanProjectPortfolio", async ({ payload, context }) => {
  const projectKey = String(
    (payload as { projectKey?: string })?.projectKey ??
      (context as { extension?: { project?: { key?: string } } })?.extension?.project?.key ??
      ""
  );
  const cloudId = (context as { cloudId?: string })?.cloudId;
  const issueKeys = await fetchProjectRecentIssueKeys(projectKey, 8);

  const results = [];
  for (const key of issueKeys) {
    try {
      const normalized = await fetchNormalizedIssueContext(key, cloudId);
      const evaluation = evaluateReleaseGate(normalized);
      const snapshot = await saveGateSnapshot(evaluation, false);
      results.push({
        issueKey: key,
        summary: normalized.summary,
        status: normalized.status,
        score: evaluation.score,
        verdict: evaluation.verdict,
        blockerCount: evaluation.blockerCount,
        topRuleIds: snapshot.topRuleIds,
        twgLinks: evaluation.teamworkSummary.totalLinkedEntities,
      });
    } catch {
      // Skip inaccessible individual issues without aborting project scan
    }
  }

  const avgScore =
    results.length > 0
      ? Math.round(results.reduce((acc, x) => acc + x.score, 0) / results.length)
      : 100;
  const history = await listGateHistory(20);

  return {
    projectKey: projectKey || "ALL",
    scannedCount: results.length,
    passCount: results.filter((x) => x.verdict === "PASS").length,
    warnCount: results.filter((x) => x.verdict === "WARN").length,
    blockCount: results.filter((x) => x.verdict === "BLOCK").length,
    avgScore,
    recurringRuleCounts: history.recurringRuleCounts,
    results,
  };
});

export const panelHandler = resolver.getDefinitions();

/**
 * Rovo Agent + Forge MCP Action: audit-issue-gate
 */
export async function auditIssueGateAction(
  payload: IssueGatePayload,
  context?: ActionContext
) {
  const issueKey = sanitizeIssueKey(payload?.issueKey ?? "");
  const cloudId = context?.cloudId ?? payload?.context?.cloudId;
  const normalized = await fetchNormalizedIssueContext(issueKey, cloudId, payload?.extraText);
  const evaluation = evaluateReleaseGate(normalized);
  await saveGateSnapshot(evaluation, false);
  return evaluation;
}

/**
 * Rovo Agent + Forge MCP Action: fetch-teamwork-context
 */
export async function fetchTeamworkContextAction(
  payload: IssueGatePayload,
  context?: ActionContext
) {
  const issueKey = sanitizeIssueKey(payload?.issueKey ?? "");
  const cloudId = context?.cloudId ?? payload?.context?.cloudId;
  const normalized = await fetchNormalizedIssueContext(issueKey, cloudId);
  return {
    issueKey: normalized.issueKey,
    summary: normalized.summary,
    status: normalized.status,
    teamwork: normalized.teamwork,
  };
}

/**
 * Rovo Agent + Forge MCP Action: post-gate-verdict
 */
export async function postGateVerdictAction(
  payload: IssueGatePayload,
  context?: ActionContext
) {
  const issueKey = sanitizeIssueKey(payload?.issueKey ?? "");
  const cloudId = context?.cloudId ?? payload?.context?.cloudId;
  const normalized = await fetchNormalizedIssueContext(issueKey, cloudId, payload?.extraText);
  const evaluation = evaluateReleaseGate(normalized);
  const comment = await postGateVerdictComment(issueKey, evaluation);
  const snapshot = await saveGateSnapshot(evaluation, true);

  return {
    posted: true,
    commentId: comment.commentId,
    snapshot,
    evaluation,
  };
}

/**
 * Rovo Agent + Forge MCP Action: list-gate-history
 */
export async function listGateHistoryAction(payload?: HistoryPayload) {
  return listGateHistory(payload?.limit ?? 10);
}

/**
 * Rovo Agent + Forge MCP Action: apply-gate-remediation
 */
export async function applyGateRemediationAction(
  payload: IssueGatePayload,
  context?: ActionContext
) {
  const issueKey = sanitizeIssueKey(payload?.issueKey ?? "");
  const cloudId = context?.cloudId ?? payload?.context?.cloudId;
  const normalized = await fetchNormalizedIssueContext(issueKey, cloudId, payload?.extraText);
  const evaluation = evaluateReleaseGate(normalized);
  const labelRes = await syncGateLabelsOnIssue(issueKey, normalized.labels, evaluation.verdict);
  const comment = await postGateVerdictComment(issueKey, evaluation);
  const snapshot = await saveGateSnapshot(evaluation, true);

  return {
    remediated: true,
    appliedLabel: labelRes.appliedLabel,
    commentId: comment.commentId,
    snapshot,
    evaluation,
  };
}

/**
 * Jira Workflow Validator: blocks release transitions when ContextGuard verdict === BLOCK
 */
export async function workflowValidatorHandler(event: {
  issue?: { key?: string };
  context?: ActionContext;
}) {
  const rawKey = event?.issue?.key ?? "";
  if (!rawKey) {
    return { result: true };
  }
  try {
    const normalized = await fetchNormalizedIssueContext(rawKey, event?.context?.cloudId);
    const evaluation = evaluateReleaseGate(normalized);
    await saveGateSnapshot(evaluation, false);
    return evaluateWorkflowValidatorDecision(evaluation);
  } catch (err) {
    return {
      result: false,
      errorMessage: `ContextGuard validator error on ${rawKey}: ${
        err instanceof Error ? err.message : "Unable to verify release gate"
      }`,
    };
  }
}
