import { z } from "zod";
import {
  AgentList,
  AgentPerformance,
  JobDraft,
  JobDraftList,
  JobDraftPreview,
  JobHistoryList,
  type AgentPerformanceQuery,
  type ApproveJobDraftRequest,
  type CreateJobDraftRequest,
  type JobDraftPreviewRequest,
  type JobHistoryQuery,
  type JobFeedbackRequest,
  type KeepFixingRequest,
  type UpdateJobDraftRequest,
  AgentProfileVersion,
  AgentProfileVersionList,
  ApiError,
  Approval,
  ApprovalList,
  CreateJobResponse,
  GithubStatus,
  IDEMPOTENCY_HEADER,
  IssueDetail,
  IssueList,
  Job,
  JobFeedback,
  JobFeedbackList,
  JobList,
  Me,
  Notification,
  NotificationList,
  OwnerSessionList,
  PairingCodeResponse,
  Project,
  RepositoryDetails,
  RepositoryHealthList,
  RepositoryList,
  SetupStatus,
  Workspace,
  RemoteAccessStatus,
  Runner,
  RunnerList,
  SystemControls,
  WorkspaceList,
  type AgentKey,
  type ApprovalDecisionRequest,
  type ApprovalStatus,
  type CreateJobRequest,
  type CreateProjectRequest,
  type JobStatus,
  type SetAgentProfileRequest,
  type UpdateProjectRequest,
} from "@nexus/contracts";

export type { Me } from "@nexus/contracts";

/** Thrown for every failed API call; `message` is safe to show to the owner. */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Issue-list filters as they live in the board URL; the API validates them (IssueListQuery). */
export interface IssueFilters {
  state?: "open" | "closed" | "all";
  labels?: string;
  assignee?: string;
  q?: string;
  page?: number;
}

export const UNREACHABLE = "Can't reach the NEXUS API. Check that it is running on the home machine.";

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { credentials: "same-origin", ...init });
  } catch {
    throw new ApiRequestError(UNREACHABLE, 0, "UNREACHABLE");
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = ApiError.safeParse(body);
    if (err.success)
      throw new ApiRequestError(
        err.data.error.message,
        res.status,
        err.data.error.code,
        err.data.error.details,
      );
    // The dev proxy answers 5xx without an ApiError body when the API is down.
    throw new ApiRequestError(
      res.status >= 500 ? UNREACHABLE : `Request failed (HTTP ${res.status}).`,
      res.status,
      "HTTP",
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new ApiRequestError(
      "The API sent a response NEXUS doesn't understand.",
      res.status,
      "BAD_RESPONSE",
    );
  return parsed.data;
}

const post = (headers: Record<string, string> = {}, body?: unknown, method = "POST"): RequestInit => ({
  method,
  headers: body === undefined ? headers : { "content-type": "application/json", ...headers },
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const api = {
  me: () => request("/v1/me", Me),
  remoteAccess: () => request("/v1/remote-access", RemoteAccessStatus),
  runners: () => request("/v1/runners", RunnerList).then((r) => r.items),
  pairRunner: () => request("/v1/runners/pair", PairingCodeResponse, post()),
  revokeRunner: (id: string) => request(`/v1/runners/${encodeURIComponent(id)}/revoke`, Runner, post()),
  system: () => request("/v1/system", SystemControls),
  setEmergencyStop: (engaged: boolean) =>
    request("/v1/system/emergency-stop", SystemControls, post({}, { engaged }, "PUT")),
  setDailyBudget: (dailyCapUsd: number) =>
    request("/v1/system/budget", SystemControls, post({}, { dailyCapUsd }, "PUT")),
  sessions: () => request("/v1/sessions", OwnerSessionList).then((l) => l.items),
  // 204: no body.
  revokeSession: (id: string) =>
    request(`/v1/sessions/${encodeURIComponent(id)}`, z.null(), post({}, undefined, "DELETE")),
  // projectId omitted = the owner-wide aggregate (the read-only "All" view).
  jobs: (q: { limit: number; status?: JobStatus; projectId?: string }) =>
    request(
      `/v1/jobs?${new URLSearchParams({
        limit: String(q.limit),
        ...(q.status && { status: q.status }),
        ...(q.projectId && { projectId: q.projectId }),
      })}`,
      JobList,
    ),
  job: (id: string) => request(`/v1/jobs/${encodeURIComponent(id)}`, Job),
  createJob: (body: CreateJobRequest, idempotencyKey: string) =>
    request("/v1/jobs", CreateJobResponse, post({ [IDEMPOTENCY_HEADER]: idempotencyKey }, body)),
  cancelJob: (id: string) => request(`/v1/jobs/${encodeURIComponent(id)}/cancel`, Job, post()),
  retryJob: (id: string, idempotencyKey: string) =>
    request(
      `/v1/jobs/${encodeURIComponent(id)}/retry`,
      CreateJobResponse,
      post({ [IDEMPOTENCY_HEADER]: idempotencyKey }),
    ),
  // Keep fixing: a new job from this one's stored changes (or the owner's answer to its questions).
  keepFixing: (id: string, idempotencyKey: string, note?: KeepFixingRequest["note"]) =>
    request(
      `/v1/jobs/${encodeURIComponent(id)}/keep-fixing`,
      CreateJobResponse,
      post({ [IDEMPOTENCY_HEADER]: idempotencyKey }, note === undefined ? undefined : { note }),
    ),
  sendFeedback: (id: string, text: JobFeedbackRequest["text"], idempotencyKey: string) =>
    request(
      `/v1/jobs/${encodeURIComponent(id)}/feedback`,
      JobFeedback,
      post({ [IDEMPOTENCY_HEADER]: idempotencyKey }, { text }),
    ),
  jobFeedback: (id: string) =>
    request(`/v1/jobs/${encodeURIComponent(id)}/feedback`, JobFeedbackList).then((l) => l.items),
  githubStatus: () => request("/v1/github/status", GithubStatus),
  // With a project: only the repositories bound to it. Without: every installed repository (binding UI).
  repositories: (projectId?: string) =>
    request(`/v1/repositories${projectId ? `?${new URLSearchParams({ projectId })}` : ""}`, RepositoryList),
  issues: (repoId: string, f: IssueFilters) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== "") params.set(k, String(v));
    return request(`/v1/repositories/${encodeURIComponent(repoId)}/issues?${params}`, IssueList);
  },
  issue: (repoId: string, number: number) =>
    request(`/v1/repositories/${encodeURIComponent(repoId)}/issues/${number}`, IssueDetail),
  // FR-GH-05: PRs, issues and CI per repository (the project's bound ones, or every installed one in All).
  repositoryHealth: (projectId?: string) =>
    request(
      `/v1/repositories/health${projectId ? `?${new URLSearchParams({ projectId })}` : ""}`,
      RepositoryHealthList,
    ),
  repositoryDetails: (repoId: string) =>
    request(`/v1/repositories/${encodeURIComponent(repoId)}/details`, RepositoryDetails),
  setup: (projectId?: string) =>
    request(`/v1/setup${projectId ? `?${new URLSearchParams({ projectId })}` : ""}`, SetupStatus),
  approvals: (q: ApprovalQuery) =>
    request(`/v1/approvals?${new URLSearchParams(q)}`, ApprovalList).then((l) => l.items),
  // Answers only after the push finished: EXECUTED with result, or FAILED with error.
  decide: (id: string, body: ApprovalDecisionRequest) =>
    request(`/v1/approvals/${encodeURIComponent(id)}/decision`, Approval, post({}, body)),
  // Newest 100 of the scope; owner-wide notices (projectId null) are in every project's list.
  notifications: (projectId?: string) =>
    request(
      `/v1/notifications?${new URLSearchParams({ limit: "100", ...(projectId && { projectId }) })}`,
      NotificationList,
    ),
  setNotificationStatus: (id: string, status: "READ" | "ACKNOWLEDGED") =>
    request(`/v1/notifications/${encodeURIComponent(id)}/status`, Notification, post({}, { status })),
  workspaces: () => request("/v1/workspaces", WorkspaceList),
  setWorkspaceEnabled: (id: string, enabled: boolean) =>
    request(`/v1/workspaces/${encodeURIComponent(id)}`, Workspace, post({}, { enabled }, "PATCH")),
  createProject: (workspaceId: string, body: CreateProjectRequest) =>
    request(`/v1/workspaces/${encodeURIComponent(workspaceId)}/projects`, Project, post({}, body)),
  updateProject: (id: string, body: UpdateProjectRequest) =>
    request(`/v1/projects/${encodeURIComponent(id)}`, Project, post({}, body, "PATCH")),
  bindRepository: (projectId: string, repoId: string, bound: boolean) =>
    request(
      `/v1/projects/${encodeURIComponent(projectId)}/repositories/${encodeURIComponent(repoId)}`,
      Project,
      post({}, undefined, bound ? "PUT" : "DELETE"),
    ),
  // Profiles resolve per project, so these need one.
  agents: (projectId: string) =>
    request(`/v1/agents?${new URLSearchParams({ projectId })}`, AgentList).then((l) => l.items),
  agentVersions: (agent: AgentKey, projectId: string) =>
    request(
      `/v1/agents/${agent}/versions?${new URLSearchParams({ projectId })}`,
      AgentProfileVersionList,
    ).then((l) => l.items),
  setAgentProfile: (agent: AgentKey, body: SetAgentProfileRequest) =>
    request(`/v1/agents/${agent}/profile`, AgentProfileVersion, post({}, body, "PUT")),
  // Jobs page: projectId omitted = the read-only "All" view.
  jobHistory: (q: Partial<JobHistoryQuery>) => request(`/v1/jobs/history?${searchOf(q)}`, JobHistoryList),
  agentPerformance: (q: Partial<AgentPerformanceQuery>) =>
    request(`/v1/agents/performance?${searchOf(q)}`, AgentPerformance),
  // Drafting calls the model once: a retry with the same key returns the same draft.
  createJobDraft: (body: CreateJobDraftRequest, idempotencyKey: string) =>
    request("/v1/job-drafts", JobDraft, post({ [IDEMPOTENCY_HEADER]: idempotencyKey }, body)),
  jobDrafts: (projectId?: string) =>
    request(`/v1/job-drafts${projectId ? `?${new URLSearchParams({ projectId })}` : ""}`, JobDraftList),
  jobDraft: (id: string) => request(`/v1/job-drafts/${encodeURIComponent(id)}`, JobDraft),
  updateJobDraft: (id: string, body: UpdateJobDraftRequest) =>
    request(`/v1/job-drafts/${encodeURIComponent(id)}`, JobDraft, post({}, body, "PATCH")),
  previewJobDraft: (id: string, body: JobDraftPreviewRequest) =>
    request(`/v1/job-drafts/${encodeURIComponent(id)}/preview`, JobDraftPreview, post({}, body)),
  // Answers after GitHub created the issue (if any) and the job exists: STARTED with jobId, or an error.
  approveJobDraft: (id: string, body: ApproveJobDraftRequest, idempotencyKey: string) =>
    request(
      `/v1/job-drafts/${encodeURIComponent(id)}/approve`,
      JobDraft,
      post({ [IDEMPOTENCY_HEADER]: idempotencyKey }, body),
    ),
  discardJobDraft: (id: string) =>
    request(`/v1/job-drafts/${encodeURIComponent(id)}/discard`, JobDraft, post()),
};

// Drops undefined and empty values so the server's defaults apply.
const searchOf = (q: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(q).flatMap(([k, v]) => (v === undefined || v === "" ? [] : [[k, String(v)]])),
  );

export type ApprovalQuery = { status: ApprovalStatus; projectId?: string } | { jobId: string };

export const keys = {
  me: ["me"] as const,
  remoteAccess: ["remote-access"] as const,
  runners: ["runners"] as const,
  system: ["system"] as const,
  sessions: ["sessions"] as const,
  jobs: ["jobs"] as const,
  job: (id: string) => ["jobs", id] as const,
  jobFeedback: (id: string) => ["jobs", id, "feedback"] as const,
  github: ["github"] as const,
  repositories: ["github", "repositories"] as const,
  repositoriesOf: (projectId: string | undefined) => ["github", "repositories", projectId ?? "all"] as const,
  issues: (repoId: string, f: IssueFilters) => ["github", "issues", repoId, f] as const,
  issue: (repoId: string, number: number) => ["github", "issue", repoId, number] as const,
  repositoryHealth: (projectId: string | undefined) => ["github", "health", projectId ?? "all"] as const,
  repositoryDetails: (repoId: string) => ["github", "details", repoId] as const,
  setup: (projectId: string | undefined) => ["setup", projectId ?? "all"] as const,
  approvals: ["approvals"] as const,
  approvalsBy: (q: ApprovalQuery) => ["approvals", q] as const,
  workspaces: ["workspaces"] as const,
  notifications: ["notifications"] as const,
  notificationsOf: (projectId: string | undefined) => ["notifications", projectId ?? "all"] as const,
  agents: ["agents"] as const,
  agentsOf: (projectId: string | undefined) => ["agents", "list", projectId ?? "none"] as const,
  agentVersions: (agent: AgentKey, projectId: string | undefined) =>
    ["agents", "versions", agent, projectId ?? "none"] as const,
  jobHistory: (q: Partial<JobHistoryQuery>) => ["jobs", "history", q] as const,
  agentPerformance: (q: Partial<AgentPerformanceQuery>) => ["jobs", "performance", q] as const,
  jobDrafts: ["job-drafts"] as const,
  jobDraftsOf: (projectId: string | undefined) => ["job-drafts", "list", projectId ?? "all"] as const,
  jobDraft: (id: string) => ["job-drafts", id] as const,
};
