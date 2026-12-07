import type { GateEvaluationResult } from "./types";

export const GATE_LABELS = {
  PASS: "contextguard-verified",
  WARN: "contextguard-warn",
  BLOCK: "contextguard-blocked",
} as const;

const ALL_GATE_LABELS = new Set<string>(Object.values(GATE_LABELS));

/**
 * Pure deterministic label transition: removes stale ContextGuard governance labels
 * and applies the single authoritative label matching the latest verdict.
 */
export function computeNextGateLabels(
  existingLabels: string[],
  verdict: GateEvaluationResult["verdict"]
): { appliedLabel: string; nextLabels: string[] } {
  const appliedLabel = GATE_LABELS[verdict];
  const preserved = (existingLabels ?? []).filter((lbl) => !ALL_GATE_LABELS.has(lbl));
  const nextLabels = [...preserved, appliedLabel];
  return { appliedLabel, nextLabels };
}

/**
 * Pure deterministic Jira workflow validator decision.
 * Blocks transitions whenever verdict === "BLOCK" (CRITICAL/HIGH blockers or score < 60).
 */
export function evaluateWorkflowValidatorDecision(evaluation: GateEvaluationResult): {
  result: boolean;
  errorMessage?: string;
} {
  if (evaluation.verdict !== "BLOCK") {
    return { result: true };
  }
  const topRules = evaluation.findings
    .filter((f) => f.severity === "CRITICAL" || f.severity === "HIGH")
    .map((f) => f.ruleId)
    .slice(0, 4)
    .join(", ");
  return {
    result: false,
    errorMessage: `ContextGuard BLOCK (${evaluation.score}/100): Resolve ${topRules || "release blockers"} on ${evaluation.issueKey} before transitioning.`,
  };
}
