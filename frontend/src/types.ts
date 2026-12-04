export type Role = "resident" | "organizer" | "moderator";
export type LocationType = "address" | "multi" | "online";
export type ScheduleMode = "flexible" | "fixed";
export type VerificationMode = "manual" | "poll" | "code";

export interface User {
  id: number;
  name: string;
  role: Role;
  department: string | null;
  points_balance: number;
}

export interface AgentCriterionCheck {
  label: string;
  status: "pass" | "warn" | "fail" | "uncertain";
  detail: string;
}

export interface AgentTraceStep {
  step: number;
  tool: string;
  status: "ok" | "warn" | "fail";
  detail: string;
  duration_ms?: number;
  checks?: AgentCriterionCheck[];
}

export interface TaskPrecheck {
  verdict: "approve" | "needs_fix";
  confidence: number;
  risk_level: "low" | "medium" | "high";
  summary: string;
  issues: string[];
  suggested_comment: string;
  source: string;
  trace: AgentTraceStep[];
}

export interface PollQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface OfflineCodeItem {
  code: string;
  used_by: number | null;
}

export interface AddressSuggestion {
  label: string;
  normalized_address: string;
  district: string;
  lat?: number;
  lng?: number;
}

export interface TaskCoordinate {
  lat: number;
  lng: number;
  label: string;
}

export type ParticipationBucket = "in_progress" | "in_review" | "archive";
export type ParticipationStatus =
  | "in_progress"
  | "needs_revision"
  | "pending_organizer"
  | "escalated_moderator"
  | "approved"
  | "rejected"
  | "expired"
  | "cancelled";

export interface ParticipationItem {
  id: number;
  task_id: number;
  resident_id: number;
  bucket: ParticipationBucket;
  effective_status: ParticipationStatus;
  can_submit: boolean;
  is_past_deadline: boolean;
  points_awarded: number;
  relevant_date: string;
  started_at: string;
  latest_submission: Submission | null;
  task: Task;
}

export interface ParticipationsResponse {
  in_progress: ParticipationItem[];
  in_review: ParticipationItem[];
  archive: ParticipationItem[];
  counts: {
    in_progress: number;
    in_review: number;
    archive: number;
  };
}

export interface AddressSuggestResponse {
  status: "ok" | "not_found";
  source: "demo_directory" | "external";
  items: AddressSuggestion[];
}

export interface Task {
  id: number;
  organizer_id: number;
  organizer_name: string;
  title: string;
  description: string;
  category: string;

  location_type: LocationType;
  address_raw: string | null;
  address_normalized: string | null;
  address_verified_source: "demo_directory" | "external" | null;
  location_zone: string | null;
  coordinates: TaskCoordinate[];

  schedule_mode: ScheduleMode;
  event_start_at: string | null;
  event_end_at: string | null;
  report_deadline_at: string;
  deadline: string;
  duration_minutes: number | null;
  max_participants: number | null;

  steps_instructions: string;
  training_material: string | null;
  conditions: string;
  criteria: string[];

  points: number;
  is_one_time: boolean;
  requires_photo: boolean;
  photo_requirement_note: string | null;
  verification_mode: VerificationMode;
  poll_questions: PollQuestion[];
  offline_codes: OfflineCodeItem[];
  available_codes_count: number;

  participant_note: string | null;

  status: "pending_moderation" | "approved" | "rejected" | "completed";
  auto_moderated: boolean;
  moderation_comment: string | null;
  ai_precheck: TaskPrecheck | null;
  created_at: string | null;
}

export interface TaskSavePayload {
  organizer_id: number;
  title: string;
  description: string;
  category: string;
  location_type: LocationType;
  address_raw?: string | null;
  address_normalized?: string | null;
  location_zone?: string | null;
  location_addresses?: string[];
  schedule_mode: ScheduleMode;
  event_start_at?: string | null;
  event_end_at?: string | null;
  report_deadline_at: string;
  duration_minutes?: number | null;
  max_participants?: number | null;
  steps_instructions: string;
  training_material?: string | null;
  conditions?: string;
  criteria: string[];
  points: number;
  is_one_time: boolean;
  requires_photo: boolean;
  photo_requirement_note?: string | null;
  verification_mode: VerificationMode;
  poll_questions?: PollQuestion[];
  offline_codes?: string[];
  participant_note?: string | null;
}

export interface Submission {
  id: number;
  task_id: number;
  task_title: string;
  task_points: number;
  task_verification_mode: string;
  task_conditions: string;
  task_criteria: string[];
  task_requires_photo: boolean;
  task_organizer_id: number | null;
  resident_id: number;
  resident_name: string;
  report_text: string;
  photo_url: string | null;
  photo_hash: string | null;
  poll_answers: Record<string, string> | null;
  submitted_code: string | null;
  status: "pending_organizer" | "needs_revision" | "escalated_moderator" | "approved" | "rejected";
  reviewer_comment: string | null;
  ai_verdict: string | null;
  ai_confidence: number | null;
  ai_summary: string | null;
  ai_trace: AgentTraceStep[];
  auto_processed: boolean;
  duplicate_flag: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface Reward {
  id: number;
  title: string;
  partner_name: string;
  description: string;
  cost_points: number;
  stock: number;
  category: string;
}

export interface UserReward {
  id: number;
  reward_id: number;
  title: string;
  partner_name: string;
  cost_points: number;
  promo_code: string;
  qr_payload: string;
  created_at: string | null;
}

export interface PointTransaction {
  id: number;
  task_id: number | null;
  reward_id: number | null;
  delta: number;
  reason: string;
  created_at: string | null;
}

export interface UserProfile {
  user: User;
  completed_task_ids: number[];
  transactions: PointTransaction[];
  submissions: Submission[];
  rewards: UserReward[];
}

export interface ModerationStats {
  total_tasks: number;
  pending_tasks: number;
  total_submissions: number;
  auto_processed_submissions: number;
  automation_rate_percent: number;
  escalated_submissions: number;
  pending_organizer_submissions: number;
  pending_organizer_submissions_by_organizer: Record<string, number>;
  duplicates_caught: number;
}
