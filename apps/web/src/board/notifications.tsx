import { getRouteApi } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Notification, NotificationCategory } from "@nexus/contracts";
import { api, keys } from "../lib/api.ts";
import { useNotifications, useWorkspaces } from "../lib/queries.ts";
import { useScope, type Scope } from "./scope.tsx";

const route = getRouteApi("/");

// Design dInbox: category colour + the Inbox tab each one lives in.
export const CATEGORY: Record<NotificationCategory, { tone: string; tab: string }> = {
  TASK_DONE: { tone: "var(--teal)", tab: "notice" },
  INFORMATIONAL: { tone: "var(--ink3)", tab: "notice" },
  TASK_FAILED: { tone: "var(--coral)", tab: "failure" },
  APPROVAL_REQUIRED: { tone: "var(--amber)", tab: "approval" },
  BUSINESS_EXCEPTION: { tone: "var(--amber)", tab: "business" },
  SECURITY_CRITICAL: { tone: "var(--coral)", tab: "security" },
};

/** The scope's notifications plus the badge count: unread ones, except approval notices (their pending card counts). */
export function useScopeNotifications() {
  const scope = useScope();
  const q = useNotifications(scope.project?.id, scope.ready);
  // shortcut: counts the newest 100 only; use NotificationList.unreadCount once approvals stop being double-listed.
  const unread = q.data?.items.filter(
    (n) => n.status === "UNREAD" && n.category !== "APPROVAL_REQUIRED",
  ).length;
  return { ...q, unread };
}

/** The scope a notification belongs to: its run's project (owner-wide notices keep the current scope). */
function useKeepOf() {
  const scope = useScope();
  const workspaces = useWorkspaces();
  return (n: Notification): Scope["keep"] => {
    const ws = workspaces.data?.items.find((w) => w.projects.some((p) => p.id === n.projectId));
    return ws
      ? { ws: ws.mode === "DEV" ? "dev" : "business", project: n.projectId ?? undefined }
      : scope.keep;
  };
}

/** Opening a notification marks it READ and deep-links to the exact run (its approval is in that drawer). */
export function useOpenNotification() {
  const navigate = route.useNavigate();
  const keepOf = useKeepOf();
  const queryClient = useQueryClient();
  const read = useMutation({
    mutationFn: (id: string) => api.setNotificationStatus(id, "READ"),
    // A failed mark leaves it unread in the inbox; nothing else depends on it.
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.notifications }),
  });
  return (n: Notification) => {
    if (n.status === "UNREAD") read.mutate(n.id);
    // The run lives in its own project: open it there so it can be decided.
    const drawer = n.subject.jobId ? `run:${n.subject.jobId}` : "settings";
    void navigate({ search: { ...keepOf(n), drawer } });
  };
}
