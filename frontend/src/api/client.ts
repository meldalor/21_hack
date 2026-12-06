import type {
  AddressSuggestResponse,
  ModerationStats,
  ParticipationItem,
  ParticipationsResponse,
  Reward,
  Role,
  Submission,
  Task,
  TaskSavePayload,
  User,
  UserProfile,
  UserReward,
} from "../types";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  if (!res.ok) {
    let msg = `Ошибка HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (typeof data?.detail === "string") {
        msg = data.detail;
      } else if (Array.isArray(data?.detail) && data.detail.length > 0) {
        msg = data.detail.map((item: { msg?: string }) => item.msg || "").filter(Boolean).join("; ");
      }
    } catch {
      // ignore json parse errors
    }
    throw new ApiError(msg, res.status);
  }
  return res.json() as Promise<T>;
}

interface AutoApprovalSetting {
  enabled: boolean;
  min_confidence: number;
}

function autoApprovalPath(organizerId?: number) {
  return organizerId === undefined
    ? "/api/settings/auto-approval/tasks"
    : `/api/organizers/${organizerId}/settings/auto-approval/reports`;
}

export const api = {
  getUsers: () => request<User[]>("/api/users"),

  getProfile: (userId: number) => request<UserProfile>(`/api/users/${userId}/profile`),

  getAutoApproval: (organizerId?: number, signal?: AbortSignal) =>
    request<AutoApprovalSetting>(autoApprovalPath(organizerId), { signal }),

  setAutoApproval: (
    patch: { enabled?: boolean; min_confidence?: number },
    organizerId?: number
  ) =>
    request<AutoApprovalSetting>(autoApprovalPath(organizerId), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }),

  suggestAddresses: (query: string, signal?: AbortSignal) =>
    request<AddressSuggestResponse>(`/api/addresses/suggest?q=${encodeURIComponent(query)}`, { signal }),

  getTasks: (role: Role, status?: string, organizerId?: number, residentId?: number) => {
    const params = new URLSearchParams({ role });
    if (status) params.set("status", status);
    if (typeof organizerId === "number") params.set("organizer_id", String(organizerId));
    if (typeof residentId === "number") params.set("resident_id", String(residentId));
    return request<Task[]>(`/api/tasks?${params.toString()}`);
  },

  getTaskDetail: (taskId: number, residentId = 1) =>
    request<{ task: Task; participation: ParticipationItem | null }>(
      `/api/tasks/${taskId}?resident_id=${residentId}`
    ),

  startTask: (taskId: number, residentId = 1) =>
    request<{ participation: ParticipationItem; already_started: boolean }>(
      `/api/tasks/${taskId}/start`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resident_id: residentId }),
      }
    ),

  getParticipations: (residentId = 1) =>
    request<ParticipationsResponse>(`/api/participations?resident_id=${residentId}`),

  createTask: (payload: TaskSavePayload) =>
    request<Task>("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  updateTask: (taskId: number, payload: TaskSavePayload) =>
    request<Task>(`/api/tasks/${taskId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  moderateTask: (taskId: number, decision: "approved" | "rejected", comment: string) =>
    request<Task>(`/api/tasks/${taskId}/moderate`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, comment }),
    }),

  completeTask: (taskId: number) =>
    request<Task>(`/api/tasks/${taskId}/complete`, {
      method: "PATCH",
    }),

  submitTask: (
    taskId: number,
    payload: {
      residentId: number;
      reportText?: string;
      pollAnswers?: Record<string, string>;
      submittedCode?: string;
      photo?: File | null;
    }
  ) => {
    const form = new FormData();
    form.append("resident_id", String(payload.residentId));
    form.append("report_text", payload.reportText ?? "");
    if (payload.pollAnswers) {
      form.append("poll_answers", JSON.stringify(payload.pollAnswers));
    }
    if (payload.submittedCode) {
      form.append("submitted_code", payload.submittedCode);
    }
    if (payload.photo) {
      form.append("photo", payload.photo);
    }
    return request<{
      submission: Submission;
      points_awarded: number;
      award_message: string;
      new_balance: number;
    }>(`/api/tasks/${taskId}/submit`, {
      method: "POST",
      body: form,
    });
  },

  getSubmissions: (opts?: { status?: string; organizerId?: number }) => {
    const params = new URLSearchParams();
    if (opts?.status) params.set("status", opts.status);
    if (typeof opts?.organizerId === "number") params.set("organizer_id", String(opts.organizerId));
    const qs = params.toString();
    return request<Submission[]>(`/api/submissions${qs ? `?${qs}` : ""}`);
  },

  reviewSubmission: (
    submissionId: number,
    decision: "approved" | "needs_revision" | "rejected" | "escalated_moderator",
    comment: string
  ) =>
    request<{
      submission: Submission;
      points_awarded: number;
      award_message: string;
      resident_balance: number;
    }>(`/api/submissions/${submissionId}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, comment }),
    }),

  getRewards: () => request<Reward[]>("/api/rewards"),

  redeemReward: (rewardId: number, userId: number) =>
    request<{
      user_reward: UserReward;
      new_balance: number;
      remaining_stock: number;
    }>(`/api/rewards/${rewardId}/redeem`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: userId }),
    }),

  getStats: () => request<ModerationStats>("/api/stats"),

  resetDemo: () => request<{ status: string }>("/api/demo/reset", { method: "POST" }),
};
