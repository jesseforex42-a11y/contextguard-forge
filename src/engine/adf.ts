import type { GateEvaluationResult } from "./types";

/**
 * Recursively extracts plain text from Atlassian Document Format (ADF) nodes
 * or plain string fields returned by Jira Cloud REST API v3.
 */
export function extractAdfText(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) {
    return node.map(extractAdfText).filter(Boolean).join("\n");
  }
  if (typeof node === "object") {
    const obj = node as Record<string, unknown>;
    const parts: string[] = [];
    if (typeof obj.text === "string") {
      parts.push(obj.text);
    }
    if (obj.type === "inlineCard" || obj.type === "blockCard") {
      const attrs = obj.attrs as Record<string, unknown> | undefined;
      if (attrs && typeof attrs.url === "string") {
        parts.push(attrs.url);
      }
    }
    if (Array.isArray(obj.content)) {
      const childText = obj.content.map(extractAdfText).filter(Boolean).join(
        obj.type === "paragraph" || obj.type === "heading" ? "" : "\n"
      );
      if (childText) parts.push(childText);
    }
    return parts.join(" ").trim();
  }
  return "";
}

/**
 * Builds a structured Atlassian Document Format (ADF) comment for Jira Cloud v3.
 */
export function buildVerdictCommentAdf(result: GateEvaluationResult): Record<string, unknown> {
  const badgeEmoji =
    result.verdict === "PASS" ? "✅" : result.verdict === "WARN" ? "⚠️" : "🛑";

  const content: Record<string, unknown>[] = [
    {
      type: "heading",
      attrs: { level: 3 },
      content: [
        {
          type: "text",
          text: `${badgeEmoji} ContextGuard Release Gate: ${result.verdict} (${result.score}/100)`,
        },
      ],
    },
    {
      type: "paragraph",
      content: [
        {
          type: "text",
          text: `${result.summaryLine} | Evaluated: ${result.evaluatedAt} | Context source: ${result.teamworkSummary.source}`,
        },
      ],
    },
  ];

  if (result.findings.length === 0) {
    content.push({
      type: "paragraph",
      content: [
        {
          type: "text",
          text: "All 10 deterministic security, release hygiene, and Teamwork Graph checks passed with 0 blockers.",
        },
      ],
    });
  } else {
    content.push({
      type: "bulletList",
      content: result.findings.map((finding) => ({
        type: "listItem",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: `[${finding.severity}] ${finding.ruleId} — ${finding.title}: `,
                marks: [{ type: "strong" }],
              },
              {
                type: "text",
                text: `${finding.evidence}. Fix: ${finding.remediation}`,
              },
            ],
          },
        ],
      })),
    });
  }

  return {
    type: "doc",
    version: 1,
    content,
  };
}
