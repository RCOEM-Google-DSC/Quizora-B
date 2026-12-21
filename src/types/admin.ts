import type { UserRole } from "@/types";

export type QuizLifecycleStatus = "draft" | "upcoming" | "live" | "finished";

export interface AdminOptionInput {
  id?: string;
  text: string;
  isCorrect: boolean;
  position: number;
}

export interface AdminQuestionInput {
  id?: string;
  text: string;
  explanation?: string | null;
  position: number;
  options: AdminOptionInput[];
}

export interface AdminQuizSummary {
  id: string;
  title: string;
  description: string;
  category: string;
  instructions: string;
  marksPerQuestion: number;
  secondsPerQuestion: number;
  durationSeconds: number;
  startsAt: string;
  endsAt: string;
  isPublished: boolean;
  isFeatured: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  questionCount: number;
  status: QuizLifecycleStatus;
  canEdit: boolean;
}

export interface AdminQuizDetail {
  quiz: Omit<AdminQuizSummary, "questionCount" | "status" | "canEdit"> & {
    questionCount: number;
    status: QuizLifecycleStatus;
    canEdit: boolean;
  };
  questions: AdminQuestionInput[];
}

export interface CreateQuizPayload {
  title: string;
  description?: string;
  category?: string;
  instructions?: string;
  marksPerQuestion: number;
  secondsPerQuestion: number;
  durationSeconds: number;
  startsAt: string;
  endsAt: string;
  isFeatured?: boolean;
  questions?: AdminQuestionInput[];
  publish?: boolean;
}

export interface UpdateQuizPayload {
  title?: string;
  description?: string;
  category?: string;
  instructions?: string;
  marksPerQuestion?: number;
  secondsPerQuestion?: number;
  durationSeconds?: number;
  startsAt?: string;
  endsAt?: string;
  isFeatured?: boolean;
  questions?: AdminQuestionInput[];
}

export interface AdminUserProfile {
  id: string;
  username: string;
  fullName: string | null;
  avatarUrl: string | null;
  role: UserRole;
  createdAt: string;
}
