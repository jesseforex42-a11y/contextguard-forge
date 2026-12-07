import Resolver from "@forge/resolver";
import { evaluateReleaseGate } from "./engine/gateEngine";
import {
  fetchNormalizedIssueContext,
  postGateVerdictComment,
  sanitizeIssueKey,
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
