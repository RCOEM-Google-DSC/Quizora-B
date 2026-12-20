import { createClient } from "@/lib/server";
import { ApiError } from "@/lib/api";
import {
  canEditQuiz,
  computeQuizLifecycleStatus,
  validateQuestionsForDraft,
  validateQuestionsForPublish,
  validateQuizMetadata,
} from "@/lib/admin-validation";
import { getAuthenticatedUser, getAuthenticatedUserRole, requireAdmin, requireRole } from "@/lib/auth";
import type { UserRole } from "@/types";
import type {
  AdminQuestionInput,
  AdminQuizDetail,
  AdminQuizSummary,
  AdminUserProfile,
  CreateQuizPayload,
  UpdateQuizPayload,
} from "@/types/admin";

const VALID_ROLES: readonly UserRole[] = [
  "super_admin",
  "quiz_admin",
  "quiz_host",
  "participant",
];

const ADMIN_ROLES: readonly UserRole[] = [
  "super_admin",
  "quiz_admin",
  "quiz_host",
];

export {
  canEditQuiz,
  computeQuizLifecycleStatus,
  validateQuestionsForDraft,
  validateQuestionsForPublish,
  validateQuizMetadata,
};

export class AdminService {
  static async getMe(): Promise<{
    authenticated: boolean;
    user: { id: string; email: string | null } | null;
    role: UserRole | null;
    isAdmin: boolean;
    isSuperAdmin: boolean;
  }> {
    try {
      const user = await getAuthenticatedUser();
      const role = await getAuthenticatedUserRole(user.id);
      return {
        authenticated: true,
        user: { id: user.id, email: user.email ?? null },
        role,
        isAdmin: ADMIN_ROLES.includes(role),
        isSuperAdmin: role === "super_admin",
      };
    } catch {
      return {
        authenticated: false,
        user: null,
        role: null,
        isAdmin: false,
        isSuperAdmin: false,
      };
    }
  }

  static async listQuizzes(): Promise<AdminQuizSummary[]> {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("quizzes")
      .select("*, questions(id)")
      .order("updated_at", { ascending: false });

    if (error) {
      throw new ApiError("internal_error", `Failed to load quizzes: ${error.message}`, 500);
    }

    const now = new Date();
    return (data || []).map((q) => {
      const questionCount = Array.isArray(q.questions) ? q.questions.length : 0;
      const status = computeQuizLifecycleStatus(q.is_published, q.starts_at, q.ends_at, now);
      return {
        id: q.id,
        title: q.title,
        description: q.description || "",
        category: q.category || "general",
        instructions: q.instructions || "",
        marksPerQuestion: q.marks_per_question,
        secondsPerQuestion: q.seconds_per_question,
        durationSeconds: q.duration_seconds,
        startsAt: q.starts_at,
        endsAt: q.ends_at,
        isPublished: q.is_published,
        isFeatured: q.is_featured,
        createdBy: q.created_by,
        createdAt: q.created_at,
        updatedAt: q.updated_at,
        questionCount,
        status,
        canEdit: canEditQuiz(q.is_published, q.starts_at, now),
      };
    });
  }

  static async getQuizDetail(quizId: string): Promise<AdminQuizDetail> {
    await requireAdmin();
    const supabase = await createClient();

    const { data, error } = await supabase.rpc("get_admin_quiz_details", {
      target_quiz_id: quizId,
    });

    if (error) {
      if (error.message.includes("not found")) {
        throw new ApiError("not_found", "Quiz not found.", 404);
      }
      if (error.message.includes("Admin privileges")) {
        throw new ApiError("forbidden", error.message, 403);
      }
      throw new ApiError("internal_error", `Failed to fetch quiz details: ${error.message}`, 500);
    }

    const payload = data as {
      quiz: {
        id: string;
        title: string;
        description: string | null;
        category: string;
        instructions: string | null;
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
      };
      questions: AdminQuestionInput[];
    };

    const now = new Date();
    const questions = payload.questions || [];
    const status = computeQuizLifecycleStatus(
      payload.quiz.isPublished,
      payload.quiz.startsAt,
      payload.quiz.endsAt,
      now
    );

    return {
      quiz: {
        ...payload.quiz,
        description: payload.quiz.description || "",
        instructions: payload.quiz.instructions || "",
        questionCount: questions.length,
        status,
        canEdit: canEditQuiz(payload.quiz.isPublished, payload.quiz.startsAt, now),
      },
      questions,
    };
  }

  static async createQuiz(payload: CreateQuizPayload): Promise<AdminQuizDetail> {
    const { user } = await requireAdmin();

    if (!payload.title || payload.title.trim().length === 0) {
      throw new ApiError("bad_request", "Quiz title is required.", 400);
    }

    validateQuizMetadata({
      title: payload.title,
      marksPerQuestion: payload.marksPerQuestion,
      secondsPerQuestion: payload.secondsPerQuestion,
      durationSeconds: payload.durationSeconds,
      startsAt: payload.startsAt,
      endsAt: payload.endsAt,
    });

    const questions = payload.questions || [];
    if (payload.publish) {
      validateQuestionsForPublish(questions);
    } else if (questions.length > 0) {
      validateQuestionsForDraft(questions);
    }

    const supabase = await createClient();

    // Always create as draft first so questions/options satisfy the publish trigger
    const { data: created, error: insertError } = await supabase
      .from("quizzes")
      .insert({
        title: payload.title.trim(),
        description: payload.description?.trim() || null,
        category: payload.category?.trim() || "general",
        instructions: payload.instructions?.trim() || null,
        marks_per_question: payload.marksPerQuestion,
        seconds_per_question: payload.secondsPerQuestion,
        duration_seconds: payload.durationSeconds,
        starts_at: payload.startsAt,
        ends_at: payload.endsAt,
        is_published: false,
        is_featured: Boolean(payload.isFeatured),
        created_by: user.id,
      })
      .select("id")
      .single();

    if (insertError || !created) {
      throw new ApiError(
        "bad_request",
        `Failed to create quiz draft: ${insertError?.message || "Database error"}`,
        400
      );
    }

    if (questions.length > 0) {
      await this.replaceQuestionsOnDraft(created.id, questions);
    }

    if (payload.publish) {
      await this.setPublishState(created.id, true);
    }

    return this.getQuizDetail(created.id);
  }

  static async updateQuiz(quizId: string, payload: UpdateQuizPayload): Promise<AdminQuizDetail> {
    await requireAdmin();
    const supabase = await createClient();

    const { data: existing, error: fetchError } = await supabase
      .from("quizzes")
      .select("id, is_published, starts_at, ends_at")
      .eq("id", quizId)
      .single();

    if (fetchError || !existing) {
      throw new ApiError("not_found", "Quiz not found.", 404);
    }

    if (!canEditQuiz(existing.is_published, existing.starts_at)) {
      throw new ApiError(
        "bad_request",
        "Published quizzes cannot be modified after their start window begins.",
        400
      );
    }

    validateQuizMetadata({
      title: payload.title,
      marksPerQuestion: payload.marksPerQuestion,
      secondsPerQuestion: payload.secondsPerQuestion,
      durationSeconds: payload.durationSeconds,
      startsAt: payload.startsAt ?? existing.starts_at,
      endsAt: payload.endsAt ?? existing.ends_at,
    });

    if (payload.questions) {
      if (existing.is_published) {
        validateQuestionsForPublish(payload.questions);
      } else {
        validateQuestionsForDraft(payload.questions);
      }
    }

    const updateFields: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (payload.title !== undefined) updateFields.title = payload.title.trim();
    if (payload.description !== undefined) {
      updateFields.description = payload.description.trim() || null;
    }
    if (payload.category !== undefined) {
      updateFields.category = payload.category.trim() || "general";
    }
    if (payload.instructions !== undefined) {
      updateFields.instructions = payload.instructions.trim() || null;
    }
    if (payload.marksPerQuestion !== undefined) {
      updateFields.marks_per_question = payload.marksPerQuestion;
    }
    if (payload.secondsPerQuestion !== undefined) {
      updateFields.seconds_per_question = payload.secondsPerQuestion;
    }
    if (payload.durationSeconds !== undefined) {
      updateFields.duration_seconds = payload.durationSeconds;
    }
    if (payload.startsAt !== undefined) updateFields.starts_at = payload.startsAt;
    if (payload.endsAt !== undefined) updateFields.ends_at = payload.endsAt;
    if (payload.isFeatured !== undefined) updateFields.is_featured = payload.isFeatured;

    // If replacing questions on a published (not-yet-live) quiz, temporarily unpublish so
    // the deferred option-count trigger does not fail mid-sync across REST calls.
    const needsTempUnpublish = existing.is_published && Boolean(payload.questions);
    if (needsTempUnpublish) {
      updateFields.is_published = false;
    }

    const { error: updateError } = await supabase
      .from("quizzes")
      .update(updateFields)
      .eq("id", quizId);

    if (updateError) {
      throw new ApiError("bad_request", `Failed to update quiz: ${updateError.message}`, 400);
    }

    if (payload.questions) {
      await this.replaceQuestionsOnDraft(quizId, payload.questions);
      if (needsTempUnpublish) {
        await this.setPublishState(quizId, true);
      }
    }

    return this.getQuizDetail(quizId);
  }

  static async setPublishState(quizId: string, publish: boolean): Promise<AdminQuizDetail> {
    await requireAdmin();
    const supabase = await createClient();

    const detail = await this.getQuizDetail(quizId);
    if (!detail.quiz.canEdit) {
      throw new ApiError(
        "bad_request",
        "Published quizzes cannot be modified or unpublished after their start window begins.",
        400
      );
    }

    if (publish) {
      validateQuestionsForPublish(detail.questions);
    }

    const { error } = await supabase
      .from("quizzes")
      .update({
        is_published: publish,
        updated_at: new Date().toISOString(),
      })
      .eq("id", quizId);

    if (error) {
      throw new ApiError("bad_request", `Failed to update publish status: ${error.message}`, 400);
    }

    return this.getQuizDetail(quizId);
  }

  static async deleteQuiz(quizId: string): Promise<{ deleted: true; id: string }> {
    await requireAdmin();
    const supabase = await createClient();

    const { data: existing, error: fetchError } = await supabase
      .from("quizzes")
      .select("id, is_published, starts_at")
      .eq("id", quizId)
      .single();

    if (fetchError || !existing) {
      throw new ApiError("not_found", "Quiz not found.", 404);
    }

    if (!canEditQuiz(existing.is_published, existing.starts_at)) {
      throw new ApiError(
        "bad_request",
        "Published quizzes cannot be deleted once their start window has begun.",
        400
      );
    }

    const { error: deleteError } = await supabase.from("quizzes").delete().eq("id", quizId);
    if (deleteError) {
      throw new ApiError("bad_request", `Failed to delete quiz: ${deleteError.message}`, 400);
    }

    return { deleted: true, id: quizId };
  }

  static async listUsers(): Promise<AdminUserProfile[]> {
    await requireRole(["super_admin"]);
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("profiles")
      .select("id, username, full_name, avatar_url, role, created_at")
      .order("created_at", { ascending: false });

    if (error) {
      throw new ApiError("internal_error", `Failed to load user profiles: ${error.message}`, 500);
    }

    return (data || []).map((u) => ({
      id: u.id,
      username: u.username,
      fullName: u.full_name,
      avatarUrl: u.avatar_url,
      role: u.role as UserRole,
      createdAt: u.created_at,
    }));
  }

  static async updateUserRole(targetUserId: string, newRole: UserRole): Promise<AdminUserProfile> {
    await requireRole(["super_admin"]);

    if (!VALID_ROLES.includes(newRole)) {
      throw new ApiError("bad_request", `Invalid role: ${newRole}`, 400);
    }

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("admin_update_user_role", {
      target_user_id: targetUserId,
      new_role: newRole,
    });

    if (error) {
      if (error.message.includes("not found")) {
        throw new ApiError("not_found", error.message, 404);
      }
      if (error.message.includes("super_admin")) {
        throw new ApiError("bad_request", error.message, 400);
      }
      throw new ApiError("bad_request", `Failed to update role: ${error.message}`, 400);
    }

    return data as AdminUserProfile;
  }

  private static async replaceQuestionsOnDraft(
    quizId: string,
    questions: AdminQuestionInput[]
  ): Promise<void> {
    const supabase = await createClient();

    // Clear existing questions for this draft (cascade deletes question_options cleanly)
    const { error: clearError } = await supabase
      .from("questions")
      .delete()
      .eq("quiz_id", quizId);

    if (clearError) {
      throw new ApiError(
        "bad_request",
        `Failed to update quiz questions: ${clearError.message}`,
        400
      );
    }

    if (questions.length === 0) return;

    const questionsToInsert = questions.map((q, idx) => ({
      quiz_id: quizId,
      text: q.text.trim(),
      position: idx + 1,
      explanation: q.explanation?.trim() || null,
    }));

    const { data: insertedQuestions, error: qInsertError } = await supabase
      .from("questions")
      .insert(questionsToInsert)
      .select("id, position")
      .order("position", { ascending: true });

    if (qInsertError || !insertedQuestions) {
      throw new ApiError(
        "bad_request",
        `Failed to insert questions: ${qInsertError?.message || "Database error"}`,
        400
      );
    }

    const optionsToInsert: Array<{
      question_id: string;
      text: string;
      is_correct: boolean;
      position: number;
    }> = [];

    insertedQuestions.forEach((insertedQ) => {
      const sourceQuestion = questions[insertedQ.position - 1];
      if (!sourceQuestion) return;
      sourceQuestion.options.forEach((opt, optIdx) => {
        optionsToInsert.push({
          question_id: insertedQ.id,
          text: opt.text.trim(),
          is_correct: Boolean(opt.isCorrect),
          position: optIdx + 1,
        });
      });
    });

    if (optionsToInsert.length > 0) {
      const { error: optInsertError } = await supabase
        .from("question_options")
        .insert(optionsToInsert);

      if (optInsertError) {
        throw new ApiError(
          "bad_request",
          `Failed to insert question options: ${optInsertError.message}`,
          400
        );
      }
    }
  }
}
