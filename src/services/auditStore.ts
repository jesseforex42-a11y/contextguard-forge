import { kvs } from "@forge/kvs";
import type { GateEvaluationResult, StoredGateSnapshot } from "../engine/types";

const HISTORY_KEY = "contextguard:history:v1";
const MAX_HISTORY_ITEMS = 40;

export async function saveGateSnapshot(
  result: GateEvaluationResult,
  postedToJira: boolean
): Promise<StoredGateSnapshot> {
  const snapshot: StoredGateSnapshot = {
    id: `${result.issueKey}:${result.evaluatedAt}`,
    issueKey: result.issueKey,
    evaluatedAt: result.evaluatedAt,
    score: result.score,
    verdict: result.verdict,
    blockerCount: result.blockerCount,
    warningCount: result.warningCount,
    topRuleIds: result.findings.map((f) => f.ruleId).slice(0, 5),
    postedToJira,
  };

  await kvs.set(`contextguard:latest:${result.issueKey}`, {
    snapshot,
    result,
  });

  const existing = (await kvs.get<StoredGateSnapshot[]>(HISTORY_KEY)) ?? [];
  const next = [snapshot, ...existing.filter((item) => item.id !== snapshot.id)].slice(
    0,
    MAX_HISTORY_ITEMS
  );
  await kvs.set(HISTORY_KEY, next);
  return snapshot;
}

export async function getLatestIssueGate(
  issueKey: string
): Promise<{ snapshot: StoredGateSnapshot; result: GateEvaluationResult } | null> {
  const stored = await kvs.get<{ snapshot: StoredGateSnapshot; result: GateEvaluationResult }>(
    `contextguard:latest:${issueKey.toUpperCase()}`
  );
  return stored ?? null;
}

export async function listGateHistory(limit: number = 10): Promise<{
  totalStored: number;
  items: StoredGateSnapshot[];
  recurringRuleCounts: Record<string, number>;
}> {
  const bounded = Math.max(1, Math.min(25, Number.isFinite(limit) ? Math.floor(limit) : 10));
  const existing = (await kvs.get<StoredGateSnapshot[]>(HISTORY_KEY)) ?? [];
  const recurringRuleCounts: Record<string, number> = {};
  for (const item of existing) {
    for (const ruleId of item.topRuleIds ?? []) {
      recurringRuleCounts[ruleId] = (recurringRuleCounts[ruleId] ?? 0) + 1;
    }
  }
  return {
    totalStored: existing.length,
    items: existing.slice(0, bounded),
    recurringRuleCounts,
  };
}
