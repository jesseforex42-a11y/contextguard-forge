export type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export type GateVerdict = "PASS" | "WARN" | "BLOCK";

export interface GateFinding {
  ruleId: string;
  category: "SECURITY" | "RELEASE" | "TEAMWORK_GRAPH";
  severity: Severity;
  penalty: number;
  title: string;
  evidence: string;
  remediation: string;
}

export interface LinkedEntity {
  id: string;
  title: string;
  type: "JIRA_ISSUE" | "CONFLUENCE_PAGE" | "REMOTE_LINK" | "TWG_OBJECT";
  relation: string;
  status?: string;
  url?: string;
  isBlocking?: boolean;
}

export interface TeamworkContextSummary {
  issueKey: string;
  source: "TEAMWORK_GRAPH_AND_JIRA" | "JIRA_REST_FALLBACK";
  cloudId?: string;
  linkedIssuesCount: number;
  linkedConfluenceCount: number;
  remoteLinksCount: number;
  twgRelationshipsCount: number;
  blockingOpenCount: number;
  hasRunbookOrSpec: boolean;
  entities: LinkedEntity[];
}

export interface NormalizedIssueContext {
  issueKey: string;
  summary: string;
  issueType: string;
  status: string;
  priority: string;
  labels: string[];
  descriptionText: string;
  commentsText: string;
  extraText?: string;
  teamwork: TeamworkContextSummary;
}

export interface GateEvaluationResult {
  issueKey: string;
  evaluatedAt: string;
  score: number;
  verdict: GateVerdict;
  blockerCount: number;
  warningCount: number;
  rulesEvaluated: number;
  findings: GateFinding[];
  teamworkSummary: {
    source: TeamworkContextSummary["source"];
    totalLinkedEntities: number;
    linkedConfluenceCount: number;
    blockingOpenCount: number;
    hasRunbookOrSpec: boolean;
  };
  summaryLine: string;
}

export interface StoredGateSnapshot {
  id: string;
  issueKey: string;
  evaluatedAt: string;
  score: number;
  verdict: GateVerdict;
  blockerCount: number;
  warningCount: number;
  topRuleIds: string[];
  postedToJira: boolean;
}
