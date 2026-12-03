import type {
  ModerationStats,
  Reward,
  Role,
  Submission,
  Task,
  User,
  UserProfile,
  UserReward,
} from "../types";

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  if (!res.ok) {
    let msg = `Ошибка HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.detail) msg = String(data.detail);
    } catch {
      // ignore json parse errors
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getUsers: () => request<User[]>("/api/users"),

  getProfile: (userId: number) => request<UserProfile>(`/api/users/${userId}/profile`),

  getTasks: (role: Role, status?: string) => {
    const params = new URLSearchParams({ role });
    if (status) params.set("status", status);
    return request<Task[]>(`/api/tasks?${params.toString()}`);
  },

  createTask: (payload: {
    organizer_id: number;
    title: string;
    description: string;
    category: string;
    conditions: string;
    points: number;
    deadline: string;
    is_one_time: boolean;
    requires_photo: boolean;
    verification_mode: string;
    poll_questions?: { id: string; question: string; options: string[] }[];
    offline_codes?: string[];
  }) =>
    request<Task>("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  updateTask: (
    taskId: number,
    payload: {
      organizer_id: number;
      title: string;
      description: string;
      category: string;
      conditions: string;
      points: number;
      deadline: string;
      is_one_time: boolean;
      requires_photo: boolean;
      verification_mode: string;
    }
  ) =>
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

  getSubmissions: (status?: string) => {
    const query = status ? `?status=${encodeURIComponent(status)}` : "";
    return request<Submission[]>(`/api/submissions${query}`);
  },

  reviewSubmission: (
    submissionId: number,
    decision: "approved" | "needs_revision" | "rejected",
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

  setAutoApprove: (enabled: boolean) =>
    request<{ auto_approve_safe_tasks: boolean }>("/api/settings/auto-approve", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    }),

  resetDemo: () => request<{ status: string }>("/api/demo/reset", { method: "POST" }),
};
