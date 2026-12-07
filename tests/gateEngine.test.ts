import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluateReleaseGate } from "../src/engine/gateEngine.ts";
import { buildVerdictCommentAdf, extractAdfText } from "../src/engine/adf.ts";
import { computeNextGateLabels, evaluateWorkflowValidatorDecision } from "../src/engine/gateGovernance.ts";
import type { NormalizedIssueContext } from "../src/engine/types.ts";

function makeCleanIssue(overrides: Partial<NormalizedIssueContext> = {}): NormalizedIssueContext {
  return {
    issueKey: "PLAT-402",
    summary: "Production release: migrate billing webhook verification to HMAC-SHA256",
    issueType: "Story",
    status: "In Review",
    priority: "High",
    labels: ["production", "security"],
    descriptionText: [
      "Acceptance Criteria:",
      "- Verify X-Signature header using constant-time HMAC-SHA256 comparison.",
      "- Reject invalid signatures with HTTP 401.",
      "Verification:",
      "- Unit test suite and integration test suite executed with 24/24 passing tests.",
      "Rollback Plan:",
      "- Toggle feature flag `billing_hmac_strict` off within 60 seconds to revert.",
    ].join("\n"),
    commentsText: "Verified on staging with real webhook fixtures; QA pass confirmed.",
    extraText: "",
    teamwork: {
      issueKey: "PLAT-402",
      source: "TEAMWORK_GRAPH_AND_JIRA",
      linkedIssuesCount: 1,
      linkedConfluenceCount: 1,
      remoteLinksCount: 1,
      twgRelationshipsCount: 1,
      blockingOpenCount: 0,
      hasRunbookOrSpec: true,
      entities: [
        {
          id: "conf-991",
          title: "Billing Webhook Security Runbook & ADR",
          type: "CONFLUENCE_PAGE",
          relation: "teamwork-graph:linked-confluence",
          isBlocking: false,
        },
        {
          id: "PLAT-400",
          title: "Webhook key rotation prep",
          type: "JIRA_ISSUE",
          relation: "relates to",
          status: "Done",
          isBlocking: false,
        },
      ],
    },
    ...overrides,
  };
}

describe("ContextGuard deterministic release gate", () => {
  it("returns PASS (100/100) for a clean, well-linked production issue", () => {
    const res = evaluateReleaseGate(makeCleanIssue(), "2026-12-07T09:30:00.000Z");
    assert.equal(res.verdict, "PASS");
    assert.equal(res.score, 100);
    assert.equal(res.blockerCount, 0);
    assert.equal(res.findings.length, 0);
    assert.equal(res.rulesEvaluated, 10);
  });

  it("BLOCKS on SEC-01 hardcoded secret and redacts sensitive token in evidence", () => {
    const fakeAwsKey = "AKIA" + "IOSFODNN7EXAMPLE";
    const res = evaluateReleaseGate(
      makeCleanIssue({
        extraText: `const awsKey = "${fakeAwsKey}";`,
      })
    );
    assert.equal(res.verdict, "BLOCK");
    assert.ok(res.blockerCount >= 1);
    const sec01 = res.findings.find((f) => f.ruleId === "SEC-01");
    assert.ok(sec01, "Expected SEC-01 finding");
    assert.equal(sec01.severity, "CRITICAL");
    assert.ok(!sec01.evidence.includes(fakeAwsKey), "Evidence must redact raw secret");
  });

  it("BLOCKS on SEC-02 auth bypass and insecure SECURITY DEFINER", () => {
    const res = evaluateReleaseGate(
      makeCleanIssue({
        extraText: "const cfg = { skipAuth: true }; CREATE FUNCTION foo() SECURITY DEFINER AS $$ ... $$;",
      })
    );
    assert.equal(res.verdict, "BLOCK");
    const sec02 = res.findings.find((f) => f.ruleId === "SEC-02");
    assert.ok(sec02);
    assert.equal(sec02.severity, "CRITICAL");
  });

  it("BLOCKS on SEC-03 destructive SQL, SEC-04 eval injection, and SEC-05 float money truncation", () => {
    const res = evaluateReleaseGate(
      makeCleanIssue({
        extraText: [
          "DROP TABLE invoices;",
          "const out = eval(userInput);",
          "const fee = parseFloat(orderAmount) * 0.01; try { send(); } catch (e) {}",
        ].join("\n"),
      })
    );
    assert.equal(res.verdict, "BLOCK");
    const ids = new Set(res.findings.map((f) => f.ruleId));
    assert.ok(ids.has("SEC-03"));
    assert.ok(ids.has("SEC-04"));
    assert.ok(ids.has("SEC-05"));
    assert.equal(res.blockerCount, 3);
  });

  it("BLOCKS on REL-01 unresolved blocking incident in Teamwork Graph", () => {
    const base = makeCleanIssue();
    const res = evaluateReleaseGate({
      ...base,
      teamwork: {
        ...base.teamwork,
        blockingOpenCount: 1,
        entities: [
          ...base.teamwork.entities,
          {
            id: "INC-909",
            title: "Production DB failover alert",
            type: "JIRA_ISSUE",
            relation: "is blocked by",
            status: "In Progress",
            isBlocking: true,
          },
        ],
      },
    });
    assert.equal(res.verdict, "BLOCK");
    assert.ok(res.findings.some((f) => f.ruleId === "REL-01"));
  });

  it("WARNS or BLOCKS on missing rollback (REL-02), missing tests (REL-03), orphaned TWG (TWG-01), and TODO ambiguity (TWG-02)", () => {
    const res = evaluateReleaseGate(
      makeCleanIssue({
        descriptionText: "TBD deploy auth hotfix soon",
        commentsText: "",
        teamwork: {
          issueKey: "PLAT-402",
          source: "JIRA_REST_FALLBACK",
          linkedIssuesCount: 0,
          linkedConfluenceCount: 0,
          remoteLinksCount: 0,
          twgRelationshipsCount: 0,
          blockingOpenCount: 0,
          hasRunbookOrSpec: false,
          entities: [],
        },
      })
    );
    const ids = new Set(res.findings.map((f) => f.ruleId));
    assert.ok(ids.has("REL-02"));
    assert.ok(ids.has("REL-03"));
    assert.ok(ids.has("TWG-01"));
    assert.ok(ids.has("TWG-02"));
    assert.equal(res.verdict, "WARN");
    assert.equal(res.score, 60);
  });

  it("extracts nested ADF text and formats valid Jira ADF verdict comment", () => {
    const sampleAdf = {
      type: "doc",
      version: 1,
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Acceptance Criteria: verify rollback plan." }],
        },
        {
          type: "paragraph",
          content: [{ type: "inlineCard", attrs: { url: "https://site.atlassian.net/wiki/spaces/ENG/pages/123" } }],
        },
      ],
    };
    const text = extractAdfText(sampleAdf);
    assert.match(text, /Acceptance Criteria/);
    assert.match(text, /atlassian\.net\/wiki/);

    const evalRes = evaluateReleaseGate(makeCleanIssue());
    const commentAdf = buildVerdictCommentAdf(evalRes);
    assert.equal(commentAdf.type, "doc");
    assert.equal(commentAdf.version, 1);
    assert.ok(Array.isArray(commentAdf.content));
  });

  it("replaces stale ContextGuard labels cleanly when syncing verdict governance labels", () => {
    const blocked = computeNextGateLabels(["release-q4", "contextguard-verified"], "BLOCK");
    assert.equal(blocked.appliedLabel, "contextguard-blocked");
    assert.deepEqual(blocked.nextLabels, ["release-q4", "contextguard-blocked"]);

    const verified = computeNextGateLabels(blocked.nextLabels, "PASS");
    assert.equal(verified.appliedLabel, "contextguard-verified");
    assert.deepEqual(verified.nextLabels, ["release-q4", "contextguard-verified"]);
  });

  it("workflow validator blocks Jira transitions on BLOCK verdict and allows PASS", () => {
    const passDecision = evaluateWorkflowValidatorDecision(evaluateReleaseGate(makeCleanIssue()));
    assert.equal(passDecision.result, true);
    assert.equal(passDecision.errorMessage, undefined);

    const blockEval = evaluateReleaseGate(
      makeCleanIssue({ descriptionText: "const AWS_KEY = 'AKIAIOSFODNN7EXAMPLE';" })
    );
    const blockDecision = evaluateWorkflowValidatorDecision(blockEval);
    assert.equal(blockDecision.result, false);
    assert.match(blockDecision.errorMessage ?? "", /ContextGuard BLOCK/);
    assert.match(blockDecision.errorMessage ?? "", /SEC-01/);
  });
});
