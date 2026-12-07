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
} from "@forge/react";
import { invoke } from "@forge/bridge";

interface PortfolioRow {
  issueKey: string;
  summary?: string;
  status?: string;
  score: number;
  verdict: "PASS" | "WARN" | "BLOCK";
  blockerCount: number;
  topRuleIds: string[];
  twgLinks?: number;
}

interface DashboardState {
  projectKey: string;
  totalIssuesAudited: number;
  passCount: number;
  warnCount: number;
  blockCount: number;
  avgScore: number;
  recurringRuleCounts: Record<string, number>;
  portfolio: PortfolioRow[];
}

function verdictAppearance(v: PortfolioRow["verdict"]): "success" | "moved" | "removed" {
  if (v === "PASS") return "success";
  if (v === "WARN") return "moved";
  return "removed";
}

const ProjectHubApp = () => {
  const [data, setData] = useState<DashboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [banner, setBanner] = useState<{ kind: "information" | "success" | "error"; text: string } | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const res = (await invoke("getProjectDashboard")) as DashboardState;
      setData(res);
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load ContextGuard Command Center.",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  const handleScanProject = async () => {
    setScanning(true);
    setBanner(null);
    try {
      const res = (await invoke("scanProjectPortfolio", {
        projectKey: data?.projectKey,
      })) as {
        projectKey: string;
        scannedCount: number;
        passCount: number;
        warnCount: number;
        blockCount: number;
        avgScore: number;
        recurringRuleCounts: Record<string, number>;
        results: PortfolioRow[];
      };
      setData({
        projectKey: res.projectKey,
        totalIssuesAudited: res.scannedCount,
        passCount: res.passCount,
        warnCount: res.warnCount,
        blockCount: res.blockCount,
        avgScore: res.avgScore,
        recurringRuleCounts: res.recurringRuleCounts,
        portfolio: res.results,
      });
      setBanner({
        kind: res.blockCount > 0 ? "information" : "success",
        text: `Live scan complete for ${res.projectKey}: ${res.scannedCount} issue(s) audited — ${res.passCount} PASS, ${res.warnCount} WARN, ${res.blockCount} BLOCK (avg ${res.avgScore}/100).`,
      });
    } catch (err) {
      setBanner({
        kind: "error",
        text: err instanceof Error ? err.message : "Project-wide scan failed.",
      });
    } finally {
      setScanning(false);
    }
  };

  if (loading) {
    return (
      <Stack space="space.150" alignInline="center">
        <Spinner size="large" />
        <Text>Loading ContextGuard Release Command Center...</Text>
      </Stack>
    );
  }

  const topRules = Object.entries(data?.recurringRuleCounts ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  return (
    <Stack space="space.250">
      <Inline space="space.200" alignBlock="center" spread="space-between">
        <Stack space="space.050">
          <Heading as="h2">ContextGuard Release Command Center ({data?.projectKey ?? "PROJECT"})</Heading>
          <Text>
            Runs on Atlassian · Zero External Egress · Portfolio Release Readiness, Workflow Validator &amp; Teamwork Graph Telemetry
          </Text>
        </Stack>
        <ButtonGroup>
          <Button appearance="primary" isDisabled={scanning} onClick={handleScanProject}>
            {scanning ? "Scanning Project Issues..." : "Scan Project Issues (Live Jira + TWG)"}
          </Button>
          <Button appearance="subtle" isDisabled={scanning} onClick={loadDashboard}>
            Refresh
          </Button>
        </ButtonGroup>
      </Inline>

      {banner && (
        <SectionMessage appearance={banner.kind}>
          <Text>{banner.text}</Text>
        </SectionMessage>
      )}

      <Inline space="space.200">
        <Box padding="space.200" backgroundColor="color.background.neutral">
          <Stack space="space.050">
            <Text>Avg Readiness Score</Text>
            <Heading as="h3">{data?.avgScore ?? 100} / 100</Heading>
          </Stack>
        </Box>
        <Box padding="space.200" backgroundColor="color.background.success">
          <Stack space="space.050">
            <Text>PASS (Ready)</Text>
            <Heading as="h3">{data?.passCount ?? 0}</Heading>
          </Stack>
        </Box>
        <Box padding="space.200" backgroundColor="color.background.warning">
          <Stack space="space.050">
            <Text>WARN</Text>
            <Heading as="h3">{data?.warnCount ?? 0}</Heading>
          </Stack>
        </Box>
        <Box padding="space.200" backgroundColor="color.background.danger">
          <Stack space="space.050">
            <Text>BLOCK (Gate Halted)</Text>
            <Heading as="h3">{data?.blockCount ?? 0}</Heading>
          </Stack>
        </Box>
      </Inline>

      {topRules.length > 0 && (
        <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
          <Stack space="space.100">
            <Heading as="h4">Top Recurring Gate Blockers Across Project</Heading>
            <Inline space="space.150">
              {topRules.map(([ruleId, count]) => (
                <Inline key={ruleId} space="space.050" alignBlock="center">
                  <Lozenge appearance="removed" isBold>{ruleId}</Lozenge>
                  <Badge appearance="removed">{count}</Badge>
                </Inline>
              ))}
            </Inline>
          </Stack>
        </Box>
      )}

      <Stack space="space.100">
        <Heading as="h3">Release Queue Audit Table ({data?.portfolio.length ?? 0} Issues)</Heading>
        {(data?.portfolio.length ?? 0) === 0 ? (
          <SectionMessage appearance="information" title="No project snapshots yet">
            <Text>Click &quot;Scan Project Issues (Live Jira + TWG)&quot; above to evaluate all recent tickets in this Jira project.</Text>
          </SectionMessage>
        ) : (
          data?.portfolio.map((row) => (
            <Box
              key={row.issueKey}
              padding="space.150"
              backgroundColor="color.background.neutral.subtle"
            >
              <Inline space="space.150" alignBlock="center" spread="space-between">
                <Stack space="space.050">
                  <Inline space="space.100" alignBlock="center">
                    <Lozenge appearance={verdictAppearance(row.verdict)} isBold>
                      {row.verdict} · {row.score}/100
                    </Lozenge>
                    <Heading as="h4">{row.issueKey}</Heading>
                    {row.summary && <Text>{row.summary}</Text>}
                  </Inline>
                  <Text>
                    Blockers: {row.blockerCount} | Rules:{" "}
                    {row.topRuleIds.length > 0 ? row.topRuleIds.join(", ") : "None — Clean Release"}
                    {row.twgLinks !== undefined ? ` | TWG Links: ${row.twgLinks}` : ""}
                  </Text>
                </Stack>
                {row.status && <Lozenge appearance="inprogress">{row.status}</Lozenge>}
              </Inline>
            </Box>
          ))
        )}
      </Stack>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ProjectHubApp />
  </React.StrictMode>
);
