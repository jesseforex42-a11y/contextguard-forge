import api, { route } from "@forge/api";
import { buildVerdictCommentAdf, extractAdfText } from "../engine/adf";
import { computeNextGateLabels } from "../engine/gateGovernance";
import type {
  GateEvaluationResult,
  LinkedEntity,
  NormalizedIssueContext,
  TeamworkContextSummary,
} from "../engine/types";

const SAFE_ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

export function sanitizeIssueKey(raw: string): string {
  const cleaned = (raw || "").trim().toUpperCase();
  if (!SAFE_ISSUE_KEY_RE.test(cleaned)) {
    throw new Error(`Invalid Jira issue key "${raw}". Expected format like PROJ-123.`);
  }
  return cleaned;
}

const DONE_STATUS_RE = /\b(?:done|closed|resolved|fixed|released|cancelled|canceled|won't do)\b/i;
const RUNBOOK_HINT_RE = /\b(?:runbook|spec|rfc|adr|architecture|design|playbook|rollback|postmortem|release|wiki|confluence)\b/i;

/**
 * Queries Atlassian Teamwork Graph (GraphQL Gateway) for objects associated
 * with the Jira issue ARI. Gracefully falls back when the site has no TWG
 * edges or scope permissions are not yet active.
 */
async function queryTeamworkGraphEdges(
  cloudId: string | undefined,
  issueId: string | undefined
): Promise<LinkedEntity[]> {
  if (!cloudId || !issueId) return [];
  const issueAri = `ari:cloud:jira:${cloudId}:issue/${issueId}`;

  const query = `
    query ContextGuardTeamworkNeighbors($ari: ID!) {
      graphStore {
        issueHasLinkedConfluencePage(id: $ari, first: 10) {
          edges {
            node {
              id
              ... on ConfluencePage {
                title
                links {
                  webui
                }
              }
            }
          }
        }
      }
    }
  `;

  try {
    const res = await api.asApp().requestGraph(query, { ari: issueAri });
    if (!res.ok) return [];
    const payload = (await res.json()) as {
      data?: {
        graphStore?: {
          issueHasLinkedConfluencePage?: {
            edges?: Array<{
              node?: { id?: string; title?: string; links?: { webui?: string } };
            }>;
          };
        };
      };
    };
    const edges = payload?.data?.graphStore?.issueHasLinkedConfluencePage?.edges ?? [];
    return edges
      .filter((e) => Boolean(e?.node?.id))
      .map((e) => ({
        id: String(e.node?.id ?? "twg-page"),
        title: String(e.node?.title ?? "Confluence Page (Teamwork Graph)"),
        type: "CONFLUENCE_PAGE" as const,
        relation: "teamwork-graph:linked-confluence",
        url: e.node?.links?.webui,
        isBlocking: false,
      }));
  } catch {
    return [];
  }
}

export async function fetchNormalizedIssueContext(
  rawIssueKey: string,
  cloudId?: string,
  extraText?: string
): Promise<NormalizedIssueContext> {
  const issueKey = sanitizeIssueKey(rawIssueKey);

  const [issueRes, remoteLinksRes] = await Promise.all([
    api
      .asApp()
      .requestJira(
        route`/rest/api/3/issue/${issueKey}?fields=summary,description,issuetype,status,priority,labels,issuelinks,comment`,
        { headers: { Accept: "application/json" } }
      ),
    api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
        headers: { Accept: "application/json" },
      })
      .catch(() => null),
  ]);

  if (!issueRes.ok) {
    const errText = await issueRes.text();
    throw new Error(`Jira API returned HTTP ${issueRes.status} for ${issueKey}: ${errText.slice(0, 200)}`);
  }

  const issueData = (await issueRes.json()) as {
    id?: string;
    key?: string;
    fields?: {
      summary?: string;
      description?: unknown;
      issuetype?: { name?: string };
      status?: { name?: string };
      priority?: { name?: string };
      labels?: string[];
      issuelinks?: Array<{
        type?: { name?: string; inward?: string; outward?: string };
        inwardIssue?: { key?: string; fields?: { summary?: string; status?: { name?: string } } };
        outwardIssue?: { key?: string; fields?: { summary?: string; status?: { name?: string } } };
      }>;
      comment?: { comments?: Array<{ body?: unknown }> };
    };
  };

  const fields = issueData.fields ?? {};
  const entities: LinkedEntity[] = [];
  let linkedIssuesCount = 0;
  let blockingOpenCount = 0;

  for (const link of fields.issuelinks ?? []) {
    const inward = link.inwardIssue;
    const outward = link.outwardIssue;
    const target = inward ?? outward;
    if (!target?.key) continue;
    linkedIssuesCount += 1;

    const relation = inward
      ? link.type?.inward ?? link.type?.name ?? "linked"
      : link.type?.outward ?? link.type?.name ?? "linked";
    const statusName = target.fields?.status?.name ?? "Unknown";
    const isBlockedRelation = /is blocked by|blocked by|caused by/i.test(relation);
    const isBlocking = isBlockedRelation && !DONE_STATUS_RE.test(statusName);
    if (isBlocking) blockingOpenCount += 1;

    entities.push({
      id: target.key,
      title: target.fields?.summary ?? target.key,
      type: "JIRA_ISSUE",
      relation,
      status: statusName,
      isBlocking,
    });
  }

  let remoteLinksCount = 0;
  let linkedConfluenceCount = 0;

  if (remoteLinksRes && remoteLinksRes.ok) {
    const remoteLinks = (await remoteLinksRes.json()) as Array<{
      id?: number | string;
      relationship?: string;
      object?: { title?: string; url?: string };
    }>;
    for (const rl of remoteLinks ?? []) {
      const url = rl.object?.url ?? "";
      const title = rl.object?.title ?? url ?? "Remote Link";
      const isConfluence = /\/wiki\/|confluence/i.test(url) || /wiki page|confluence/i.test(rl.relationship ?? "");
      if (isConfluence) {
        linkedConfluenceCount += 1;
      } else {
        remoteLinksCount += 1;
      }
      entities.push({
        id: String(rl.id ?? title.slice(0, 24)),
        title,
        type: isConfluence ? "CONFLUENCE_PAGE" : "REMOTE_LINK",
        relation: rl.relationship ?? (isConfluence ? "confluence-link" : "remote-link"),
        url,
        isBlocking: false,
      });
    }
  }

  // Enrich with Atlassian Teamwork Graph relationships
  const twgEntities = await queryTeamworkGraphEdges(cloudId, issueData.id);
  const existingTitles = new Set(entities.map((e) => e.title.toLowerCase()));
  let twgRelationshipsCount = 0;
  for (const twg of twgEntities) {
    twgRelationshipsCount += 1;
    if (!existingTitles.has(twg.title.toLowerCase())) {
      linkedConfluenceCount += 1;
      entities.push(twg);
    }
  }

  const descriptionText = extractAdfText(fields.description);
  const commentsText = (fields.comment?.comments ?? [])
    .slice(-10)
    .map((c) => extractAdfText(c.body))
    .filter(Boolean)
    .join("\n");

  const hasRunbookOrSpec =
    linkedConfluenceCount > 0 ||
    entities.some((e) => RUNBOOK_HINT_RE.test(`${e.title} ${e.url ?? ""} ${e.relation}`)) ||
    RUNBOOK_HINT_RE.test(`${descriptionText}\n${extraText ?? ""}`);

  const teamwork: TeamworkContextSummary = {
    issueKey,
    source: twgRelationshipsCount > 0 ? "TEAMWORK_GRAPH_AND_JIRA" : "JIRA_REST_FALLBACK",
    cloudId,
    linkedIssuesCount,
    linkedConfluenceCount,
    remoteLinksCount,
    twgRelationshipsCount,
    blockingOpenCount,
    hasRunbookOrSpec,
    entities,
  };

  return {
    issueKey,
    summary: fields.summary ?? issueKey,
    issueType: fields.issuetype?.name ?? "Task",
    status: fields.status?.name ?? "Unknown",
    priority: fields.priority?.name ?? "Medium",
    labels: fields.labels ?? [],
    descriptionText,
    commentsText,
    extraText,
    teamwork,
  };
}

export async function postGateVerdictComment(
  rawIssueKey: string,
  result: GateEvaluationResult
): Promise<{ commentId: string }> {
  const issueKey = sanitizeIssueKey(rawIssueKey);
  const body = buildVerdictCommentAdf(result);

  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ body }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to post Jira comment on ${issueKey} (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }

  const created = (await res.json()) as { id?: string };
  return { commentId: String(created.id ?? "created") };
}

export async function syncGateLabelsOnIssue(
  rawIssueKey: string,
  existingLabels: string[],
  verdict: GateEvaluationResult["verdict"]
): Promise<{ appliedLabel: string; nextLabels: string[] }> {
  const issueKey = sanitizeIssueKey(rawIssueKey);
  const { appliedLabel, nextLabels } = computeNextGateLabels(existingLabels, verdict);

  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}`, {
    method: "PUT",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      fields: { labels: nextLabels },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to update Jira labels on ${issueKey} (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }

  return { appliedLabel, nextLabels };
}

export async function fetchProjectRecentIssueKeys(
  rawProjectKey: string,
  maxResults: number = 10
): Promise<string[]> {
  const projectKey = (rawProjectKey || "").trim().toUpperCase().replace(/[^A-Z0-9_]/g, "");
  if (!projectKey) return [];
  const bounded = Math.max(1, Math.min(15, Math.floor(maxResults)));
  const jql = `project = "${projectKey}" ORDER BY updated DESC`;

  const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      jql,
      maxResults: bounded,
      fields: ["summary"],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Jira JQL search failed for project ${projectKey} (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as { issues?: Array<{ key?: string }> };
  return (data.issues ?? [])
    .map((i) => String(i.key ?? "").trim())
    .filter((k) => SAFE_ISSUE_KEY_RE.test(k));
}
