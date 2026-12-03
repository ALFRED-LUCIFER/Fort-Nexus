import { describe, expect, it } from "vitest";
import {
  PushDraftPrAction,
  UploadChangesetRequest,
  AgentProfileSettings,
  ChangesetFile,
  CreateJobRequest,
  JOB_TRANSITIONS,
  JobStatus,
  TERMINAL_JOB_STATUSES,
  canTransition,
  runnerStatus,
  QaReview,
  JobFeedbackRequest,
  FEEDBACK_MAX,
  Verification,
} from "./index.ts";

const PID = "0190f0a0-0000-7000-8000-000000000001";

describe("job state machine", () => {
  it("terminal states have no exits", () => {
    for (const s of TERMINAL_JOB_STATUSES) expect(JOB_TRANSITIONS[s]).toEqual([]);
  });

  it("only references known states", () => {
    for (const targets of Object.values(JOB_TRANSITIONS))
      for (const t of targets) expect(JobStatus.options).toContain(t);
  });

  it("follows the PRD happy path and rejects skips", () => {
    const path = ["DRAFT", "VALIDATING", "QUEUED", "PREPARING", "RUNNING", "VERIFYING", "COMPLETED"] as const;
    for (let i = 1; i < path.length; i++) expect(canTransition(path[i - 1]!, path[i]!)).toBe(true);
    expect(canTransition("QUEUED", "COMPLETED")).toBe(false);
    expect(canTransition("COMPLETED", "QUEUED")).toBe(false);
  });
});

describe("CreateJobRequest", () => {
  it("rejects shell text and unknown fields", () => {
    expect(CreateJobRequest.safeParse({ jobType: "RUNNER_DIAGNOSTIC", preset: "rm -rf /" }).success).toBe(
      false,
    );
    expect(
      CreateJobRequest.safeParse({ jobType: "RUNNER_DIAGNOSTIC", preset: "node-version", cmd: "ls" }).success,
    ).toBe(false);
    expect(
      CreateJobRequest.safeParse({ jobType: "RUNNER_DIAGNOSTIC", preset: "node-version", projectId: PID })
        .success,
    ).toBe(true);
  });
});

describe("runnerStatus", () => {
  const now = new Date("2026-10-28T10:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);
  it("maps heartbeat age to ONLINE / STALE / OFFLINE", () => {
    expect(runnerStatus(ago(1_000), false, now)).toBe("ONLINE");
    expect(runnerStatus(ago(30_000), false, now)).toBe("STALE");
    expect(runnerStatus(ago(120_000), false, now)).toBe("OFFLINE");
    expect(runnerStatus(null, false, now)).toBe("OFFLINE");
    expect(runnerStatus(ago(1_000), true, now)).toBe("REVOKED");
  });
});

describe("DEV_ISSUE_TO_PR", () => {
  it("applies budget defaults and caps", () => {
    const r = CreateJobRequest.parse({
      jobType: "DEV_ISSUE_TO_PR",
      repositoryId: "123",
      issueNumber: 42,
      projectId: PID,
    });
    expect(r).toMatchObject({ budget: { maxWallClockMinutes: 45, maxTurns: 60, maxCostUsd: 5 } });
    expect(
      CreateJobRequest.safeParse({
        jobType: "DEV_ISSUE_TO_PR",
        repositoryId: "123",
        issueNumber: 42,
        budget: { maxCostUsd: 500 },
      }).success,
    ).toBe(false);
    expect(
      CreateJobRequest.safeParse({ jobType: "RUNNER_DIAGNOSTIC", preset: "host-info", repositoryId: "1" })
        .success,
    ).toBe(false);
  });

  it("rejects changeset paths that escape the repo or touch .git", () => {
    const file = (path: string) => ({ change: "added", path, mode: "100644", contentBase64: "aGk=" });
    for (const bad of ["../x", "/etc/passwd", "a/../../b", ".git/config", "a//b", "a\\b", "./a"])
      expect(ChangesetFile.safeParse(file(bad)).success, bad).toBe(false);
    for (const ok of ["src/a.ts", ".github/workflows/ci.yml", "a/.gitignore"])
      expect(ChangesetFile.safeParse(file(ok)).success, ok).toBe(true);
  });

  it("lets the server finish an approved action", () => {
    expect(canTransition("VERIFYING", "AWAITING_APPROVAL")).toBe(true);
    expect(canTransition("AWAITING_APPROVAL", "COMPLETED")).toBe(true);
  });
});

describe("project scoping", () => {
  it("requires a project on every job", () => {
    expect(CreateJobRequest.safeParse({ jobType: "RUNNER_DIAGNOSTIC", preset: "host-info" }).success).toBe(
      false,
    );
    expect(
      CreateJobRequest.safeParse({ jobType: "DEV_ISSUE_TO_PR", repositoryId: "1", issueNumber: 1 }).success,
    ).toBe(false);
  });
});

describe("agent profile contracts", () => {
  it("agent settings are a closed set of typed tools", () => {
    const base = {
      engine: "MESSAGES_API",
      autonomy: "DRAFT",
      maxCostUsdPerTask: 1,
      maxTurns: 5,
      responseDetail: "BRIEF",
    };
    expect(AgentProfileSettings.safeParse({ ...base, tools: ["research.search"] }).success).toBe(true);
    expect(AgentProfileSettings.safeParse({ ...base, tools: ["shell.exec"] }).success).toBe(false);
    expect(
      AgentProfileSettings.safeParse({ ...base, tools: [], model: "https://evil.example" }).success,
    ).toBe(false);
  });
});

describe("self-healing run contracts", () => {
  it("caps QA defects at 20", () => {
    const defect = { severity: "minor" as const, file: null, evidence: "x" };
    const review = (n: number) => ({
      status: "reviewed" as const,
      verdict: "defects" as const,
      defects: Array.from({ length: n }, () => defect),
      reason: null,
    });
    expect(QaReview.safeParse(review(20)).success).toBe(true);
    expect(QaReview.safeParse(review(21)).success).toBe(false);
  });

  it("rejects feedback over the limit", () => {
    expect(JobFeedbackRequest.safeParse({ text: "a".repeat(FEEDBACK_MAX) }).success).toBe(true);
    expect(JobFeedbackRequest.safeParse({ text: "a".repeat(FEEDBACK_MAX + 1) }).success).toBe(false);
  });

  it.each([
    ["upload", () => UploadChangesetRequest.shape.notes],
    ["push action", () => PushDraftPrAction.shape.notes],
  ] as const)("caps the %s notes at 5 entries of 500 characters, and they stay optional", (_name, schema) => {
    const notes = schema();
    expect(notes.safeParse(undefined).success).toBe(true);
    expect(notes.safeParse(Array.from({ length: 5 }, () => "a".repeat(500))).success).toBe(true);
    expect(notes.safeParse(Array.from({ length: 6 }, () => "a")).success).toBe(false);
    expect(notes.safeParse(["a".repeat(501)]).success).toBe(false);
  });

  it("lets a verifying run go back to running", () => {
    expect(canTransition("VERIFYING", "RUNNING")).toBe(true);
  });

  it("still parses a stored verification without failureKind", () => {
    const stored = {
      status: "passed",
      reason: null,
      source: "package.json",
      install: null,
      test: ["pnpm", "test"],
      exitCode: 0,
      durationMs: 10,
      outputTail: "",
    };
    expect(Verification.safeParse(stored).success).toBe(true);
    expect(Verification.safeParse({ ...stored, failureKind: "environment" }).success).toBe(true);
    expect(Verification.safeParse({ ...stored, failureKind: "nope" }).success).toBe(false);
  });
});
