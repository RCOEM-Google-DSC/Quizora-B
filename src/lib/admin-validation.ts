import type { AdminQuestionInput, QuizLifecycleStatus } from "../types/admin.ts";

export class AdminValidationError extends Error {
  readonly code = "bad_request" as const;
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = "AdminValidationError";
  }
}

export function computeQuizLifecycleStatus(
  isPublished: boolean,
  startsAt: string,
  endsAt: string,
  now: Date = new Date()
): QuizLifecycleStatus {
  if (!isPublished) return "draft";
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (now < start) return "upcoming";
  if (now >= end) return "finished";
  return "live";
}

export function canEditQuiz(
  isPublished: boolean,
  startsAt: string,
  now: Date = new Date()
): boolean {
  if (!isPublished) return true;
  return now < new Date(startsAt);
}

export function validateQuizMetadata(input: {
  title?: string;
  marksPerQuestion?: number;
  secondsPerQuestion?: number;
  durationSeconds?: number;
  startsAt?: string;
  endsAt?: string;
}): void {
  if (input.title !== undefined && input.title.trim().length === 0) {
    throw new AdminValidationError("Quiz title cannot be empty.");
  }
  if (
    input.marksPerQuestion !== undefined &&
    (!Number.isInteger(input.marksPerQuestion) || input.marksPerQuestion <= 0)
  ) {
    throw new AdminValidationError("Marks per question must be a positive integer.");
  }
  if (
    input.secondsPerQuestion !== undefined &&
    (!Number.isInteger(input.secondsPerQuestion) || input.secondsPerQuestion <= 0)
  ) {
    throw new AdminValidationError("Seconds per question must be a positive integer.");
  }
  if (
    input.durationSeconds !== undefined &&
    (!Number.isInteger(input.durationSeconds) || input.durationSeconds <= 0)
  ) {
    throw new AdminValidationError("Quiz duration must be a positive integer.");
  }
  if (input.startsAt !== undefined && input.endsAt !== undefined) {
    const startMs = new Date(input.startsAt).getTime();
    const endMs = new Date(input.endsAt).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
      throw new AdminValidationError("Start and end times must be valid dates.");
    }
    if (endMs <= startMs) {
      throw new AdminValidationError("Quiz end time must be after start time.");
    }
  }
}

export function validateQuestionsForDraft(questions: AdminQuestionInput[]): void {
  questions.forEach((q, qIdx) => {
    if (!q.text || q.text.trim().length === 0) {
      throw new AdminValidationError(`Question ${qIdx + 1} text cannot be empty.`);
    }
    q.options.forEach((opt, oIdx) => {
      if (!opt.text || opt.text.trim().length === 0) {
        throw new AdminValidationError(
          `Question ${qIdx + 1}, Option ${oIdx + 1} text cannot be empty.`
        );
      }
    });
  });
}

export function validateQuestionsForPublish(questions: AdminQuestionInput[]): void {
  if (questions.length === 0) {
    throw new AdminValidationError(
      "A quiz must have at least one question before publishing."
    );
  }

  validateQuestionsForDraft(questions);

  questions.forEach((q, idx) => {
    if (q.options.length < 2) {
      throw new AdminValidationError(
        `Question ${idx + 1} must have at least 2 options before publishing.`
      );
    }
    const correctCount = q.options.filter((opt) => opt.isCorrect).length;
    if (correctCount !== 1) {
      throw new AdminValidationError(
        `Question ${idx + 1} must have exactly 1 correct option (currently has ${correctCount}).`
      );
    }
  });
}
