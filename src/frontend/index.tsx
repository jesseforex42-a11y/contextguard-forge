import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ButtonGroup,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  TextArea,
} from "@forge/react";
import { invoke } from "@forge/bridge";
import type { GateEvaluationResult, GateFinding, TeamworkContextSummary } from "../engine/types";

interface GatePanelState {
  issueSummary: string;
  issueStatus: string;
  evaluation: GateEvaluationResult;
  teamwork: TeamworkContextSummary;
  lastSavedAt: string | null;
}

function verdictAppearance(verdict: GateEvaluationResult["verdict"]): "success" | "moved" | "removed" {
  if (verdict === "PASS") return "success";
  if (verdict === "WARN") return "moved";
  return "removed";
}

function severityAppearance(sev: GateFinding["severity"]): "removed" | "moved" | "inprogress" | "default" {
  if (sev === "CRITICAL" || sev === "HIGH") return "removed";
  if (sev === "MEDIUM") return "moved";
  return "default";
}

const App = () => {
  const [state, setState] = useState<GatePanelState | null>(null);
  const [extraText, setExtraText] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: "information" | "success" | "error"; text: string } | null>(null);

  const loadGate = async () => {
    setLoading(true);
    setBanner(null);
    try {
      const res = (await invoke("getIssueGateState")) as GatePanelState;
      setState(res);
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load ContextGuard state.",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadGate();
  }, []);

  const handleRunScan = async () => {
    if (!state) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = (await invoke("runManualGate", {
        issueKey: state.evaluation.issueKey,
        extraText,
      })) as { evaluation: GateEvaluationResult; teamwork: TeamworkContextSummary };
      setState((prev) =>
        prev
          ? {
              ...prev,
              evaluation: res.evaluation,
              teamwork: res.teamwork,
              lastSavedAt: res.evaluation.evaluatedAt,
            }
          : prev
      );
      setBanner({
        kind: "success",
        text: `Deterministic gate snapshot saved: ${res.evaluation.verdict} (${res.evaluation.score}/100).`,
      });
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to run ContextGuard scan.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePostComment = async () => {
    if (!state) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = (await invoke("postVerdictFromPanel", {
        issueKey: state.evaluation.issueKey,
        extraText,
      })) as { evaluation: GateEvaluationResult; commentId: string };
      setState((prev) =>
        prev
          ? {
              ...prev,
              evaluation: res.evaluation,
              lastSavedAt: res.evaluation.evaluatedAt,
            }
          : prev
      );
      setBanner({
        kind: "success",
        text: `Posted ContextGuard verdict comment (#${res.commentId}) to ${res.evaluation.issueKey}.`,
      });
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to post verdict comment.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSyncLabelAndPost = async () => {
    if (!state) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = (await invoke("applyRemediationFromPanel", {
        issueKey: state.evaluation.issueKey,
        extraText,
      })) as { evaluation: GateEvaluationResult; appliedLabel: string; commentId: string };
      setState((prev) =>
        prev
          ? {
              ...prev,
              evaluation: res.evaluation,
              lastSavedAt: res.evaluation.evaluatedAt,
            }
          : prev
      );
      setBanner({
        kind: "success",
        text: `Synced governance label "${res.appliedLabel}" and posted audit comment (#${res.commentId}) on ${res.evaluation.issueKey}.`,
      });
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to sync governance label.",
      });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Stack space="space.100" alignInline="center">
        <Spinner size="medium" />
        <Text>Running deterministic ContextGuard release gate...</Text>
      </Stack>
    );
  }

  if (!state) {
    return (
      <SectionMessage appearance="error" title="ContextGuard unavailable">
        <Text>{banner?.text ?? "Unable to inspect this Jira issue."}</Text>
      </SectionMessage>
    );
  }

  const { evaluation, teamwork } = state;

  return (
    <Stack space="space.200">
      <Inline space="space.150" alignBlock="center" spread="space-between">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h3">ContextGuard Release Gate</Heading>
          <Lozenge appearance={verdictAppearance(evaluation.verdict)} isBold>
            {evaluation.verdict} · {evaluation.score}/100
          </Lozenge>
        </Inline>
        <Inline space="space.100" alignBlock="center">
          <Text>Blockers</Text>
          <Badge appearance={evaluation.blockerCount > 0 ? "removed" : "added"}>
            {evaluation.blockerCount}
          </Badge>
          <Text>TWG Links</Text>
          <Badge appearance="primary">{evaluation.teamworkSummary.totalLinkedEntities}</Badge>
        </Inline>
      </Inline>

      <Text>{evaluation.summaryLine}</Text>

      <Box padding="space.150" backgroundColor="color.background.neutral">
        <Stack space="space.075">
          <Text>
            Teamwork Graph Source: {teamwork.source} | Confluence Specs/Runbooks:{" "}
            {teamwork.linkedConfluenceCount} | Open Blockers: {teamwork.blockingOpenCount}
          </Text>
          <Text>
            MCP & Rovo Ready: Same deterministic engine exposed via ContextGuard MCP + Rovo Gatekeeper Agent.
          </Text>
        </Stack>
      </Box>

      {banner && (
        <SectionMessage appearance={banner.kind}>
          <Text>{banner.text}</Text>
        </SectionMessage>
      )}

      {evaluation.findings.length === 0 ? (
        <SectionMessage appearance="success" title="All 10 deterministic checks passed">
          <Text>Zero security blockers, rollback & verification evidence present, and Teamwork Graph linked.</Text>
        </SectionMessage>
      ) : (
        <Stack space="space.100">
          <Heading as="h4">Findings ({evaluation.findings.length})</Heading>
          {evaluation.findings.map((finding) => (
            <Box
              key={finding.ruleId}
              padding="space.150"
              backgroundColor="color.background.neutral.subtle"
            >
              <Stack space="space.050">
                <Inline space="space.100" alignBlock="center">
                  <Lozenge appearance={severityAppearance(finding.severity)} isBold>
                    {finding.severity}
                  </Lozenge>
                  <Text>
                    {finding.ruleId}: {finding.title} (-{finding.penalty})
                  </Text>
                </Inline>
                <Text>Evidence: {finding.evidence}</Text>
                <Text>Remediation: {finding.remediation}</Text>
              </Stack>
            </Box>
          ))}
        </Stack>
      )}

      <Stack space="space.100">
        <Text>Optional: Paste PR diff, SQL migration, or deployment notes to audit before merge</Text>
        <TextArea
          id="extra-diff-input"
          name="extraText"
          placeholder="Paste git diff, SQL migration, or release notes..."
          value={extraText}
          onChange={(e) => setExtraText(e.target.value)}
        />
        <ButtonGroup>
          <Button appearance="primary" isDisabled={busy} onClick={handleRunScan}>
            {busy ? "Scanning..." : "Run Gate & Save Snapshot"}
          </Button>
          <Button appearance="default" isDisabled={busy} onClick={handleSyncLabelAndPost}>
            Sync Gate Label &amp; Post Verdict
          </Button>
          <Button appearance="subtle" isDisabled={busy} onClick={handlePostComment}>
            Comment Only
          </Button>
          <Button appearance="subtle" isDisabled={busy} onClick={loadGate}>
            Refresh
          </Button>
        </ButtonGroup>
      </Stack>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
