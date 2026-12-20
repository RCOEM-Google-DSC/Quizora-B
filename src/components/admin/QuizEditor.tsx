"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Loader2,
  Lock,
  Plus,
  Rocket,
  Save,
  Trash2,
} from "lucide-react";
import type { AdminQuestionInput, AdminQuizDetail } from "@/types/admin";

interface QuizEditorProps {
  initialDetail: AdminQuizDetail | null;
  onCancel: () => void;
  onSaved: (saved: AdminQuizDetail, message: string) => void;
}

function toLocalDatetimeValue(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function createEmptyQuestion(position: number): AdminQuestionInput {
  return {
    text: "",
    explanation: "",
    position,
    options: [
      { text: "", isCorrect: true, position: 1 },
      { text: "", isCorrect: false, position: 2 },
      { text: "", isCorrect: false, position: 3 },
      { text: "", isCorrect: false, position: 4 },
    ],
  };
}

export function QuizEditor({ initialDetail, onCancel, onSaved }: QuizEditorProps) {
  const isEditing = Boolean(initialDetail);
  const isLocked = Boolean(initialDetail && !initialDetail.quiz.canEdit);
  const isPublished = Boolean(initialDetail?.quiz.isPublished);

  const [title, setTitle] = useState(initialDetail?.quiz.title ?? "");
  const [description, setDescription] = useState(initialDetail?.quiz.description ?? "");
  const [category, setCategory] = useState(initialDetail?.quiz.category ?? "General");
  const [instructions, setInstructions] = useState(
    initialDetail?.quiz.instructions ??
      "Select the single best answer for each question before the timer expires."
  );
  const [marksPerQuestion, setMarksPerQuestion] = useState(
    String(initialDetail?.quiz.marksPerQuestion ?? 2)
  );
  const [secondsPerQuestion, setSecondsPerQuestion] = useState(
    String(initialDetail?.quiz.secondsPerQuestion ?? 30)
  );
  const [durationMinutes, setDurationMinutes] = useState(
    String(Math.max(1, Math.round((initialDetail?.quiz.durationSeconds ?? 300) / 60)))
  );
  const [startsAt, setStartsAt] = useState(() =>
    initialDetail
      ? toLocalDatetimeValue(initialDetail.quiz.startsAt)
      : toLocalDatetimeValue(new Date(Date.now() + 60 * 60 * 1000).toISOString())
  );
  const [endsAt, setEndsAt] = useState(() =>
    initialDetail
      ? toLocalDatetimeValue(initialDetail.quiz.endsAt)
      : toLocalDatetimeValue(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString())
  );
  const [isFeatured, setIsFeatured] = useState(Boolean(initialDetail?.quiz.isFeatured));
  const [questions, setQuestions] = useState<AdminQuestionInput[]>(
    initialDetail?.questions?.length
      ? initialDetail.questions.map((q, idx) => ({
          ...q,
          explanation: q.explanation ?? "",
          position: idx + 1,
          options: q.options.map((opt, oIdx) => ({ ...opt, position: oIdx + 1 })),
        }))
      : [createEmptyQuestion(1)]
  );

  const [savingMode, setSavingMode] = useState<"draft" | "publish" | "unpublish" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const updateQuestion = (qIndex: number, patch: Partial<AdminQuestionInput>) => {
    setQuestions((prev) =>
      prev.map((q, i) => (i === qIndex ? { ...q, ...patch } : q))
    );
  };

  const addQuestion = () => {
    setQuestions((prev) => [...prev, createEmptyQuestion(prev.length + 1)]);
  };

  const removeQuestion = (qIndex: number) => {
    setQuestions((prev) =>
      prev.filter((_, i) => i !== qIndex).map((q, idx) => ({ ...q, position: idx + 1 }))
    );
  };

  const moveQuestion = (qIndex: number, direction: -1 | 1) => {
    const target = qIndex + direction;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const next = [...prev];
      const [item] = next.splice(qIndex, 1);
      next.splice(target, 0, item);
      return next.map((q, idx) => ({ ...q, position: idx + 1 }));
    });
  };

  const addOption = (qIndex: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex || q.options.length >= 6) return q;
        return {
          ...q,
          options: [
            ...q.options,
            { text: "", isCorrect: false, position: q.options.length + 1 },
          ],
        };
      })
    );
  };

  const removeOption = (qIndex: number, oIndex: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex || q.options.length <= 2) return q;
        const filtered = q.options
          .filter((_, idx) => idx !== oIndex)
          .map((opt, idx) => ({ ...opt, position: idx + 1 }));
        if (!filtered.some((opt) => opt.isCorrect) && filtered.length > 0) {
          filtered[0].isCorrect = true;
        }
        return { ...q, options: filtered };
      })
    );
  };

  const updateOptionText = (qIndex: number, oIndex: number, text: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        return {
          ...q,
          options: q.options.map((opt, idx) => (idx === oIndex ? { ...opt, text } : opt)),
        };
      })
    );
  };

  const setCorrectOption = (qIndex: number, oIndex: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        return {
          ...q,
          options: q.options.map((opt, idx) => ({
            ...opt,
            isCorrect: idx === oIndex,
          })),
        };
      })
    );
  };

  const buildPayload = (publishFlag?: boolean) => {
    const startIso = startsAt ? new Date(startsAt).toISOString() : "";
    const endIso = endsAt ? new Date(endsAt).toISOString() : "";
    const parsedMarks = parseInt(marksPerQuestion, 10) || 1;
    const parsedSecPerQ = parseInt(secondsPerQuestion, 10) || 30;
    const parsedDurationSec = Math.max(60, (parseInt(durationMinutes, 10) || 5) * 60);

    return {
      title,
      description,
      category,
      instructions,
      marksPerQuestion: parsedMarks,
      secondsPerQuestion: parsedSecPerQ,
      durationSeconds: parsedDurationSec,
      startsAt: startIso,
      endsAt: endIso,
      isFeatured,
      questions: questions.map((q, idx) => ({
        text: q.text,
        explanation: q.explanation || null,
        position: idx + 1,
        options: q.options.map((opt, oIdx) => ({
          text: opt.text,
          isCorrect: opt.isCorrect,
          position: oIdx + 1,
        })),
      })),
      ...(publishFlag !== undefined ? { publish: publishFlag } : {}),
    };
  };

  const handleSave = async (mode: "draft" | "publish") => {
    if (isLocked) return;
    setError(null);
    setSavingMode(mode);

    try {
      const shouldPublish = mode === "publish";
      if (!isEditing) {
        const res = await fetch("/api/admin/quizzes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildPayload(shouldPublish)),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Failed to create quiz.");
        }
        onSaved(
          json.data,
          shouldPublish ? "Quiz created and published!" : "Quiz draft created!"
        );
      } else {
        const quizId = initialDetail!.quiz.id;
        const patchRes = await fetch(`/api/admin/quizzes/${quizId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildPayload()),
        });
        const patchJson = await patchRes.json();
        if (!patchRes.ok || !patchJson.success) {
          throw new Error(patchJson.error || "Failed to save quiz changes.");
        }

        let finalData: AdminQuizDetail = patchJson.data;
        if (shouldPublish && !finalData.quiz.isPublished) {
          const pubRes = await fetch(`/api/admin/quizzes/${quizId}/publish`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ publish: true }),
          });
          const pubJson = await pubRes.json();
          if (!pubRes.ok || !pubJson.success) {
            throw new Error(pubJson.error || "Saved changes, but failed to publish quiz.");
          }
          finalData = pubJson.data;
        }

        onSaved(
          finalData,
          shouldPublish ? "Quiz saved and published!" : "Quiz changes saved!"
        );
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save quiz.");
    } finally {
      setSavingMode(null);
    }
  };

  const handleUnpublish = async () => {
    if (!initialDetail || isLocked) return;
    setError(null);
    setSavingMode("unpublish");

    try {
      const res = await fetch(`/api/admin/quizzes/${initialDetail.quiz.id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publish: false }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to move quiz back to draft.");
      }
      onSaved(json.data, "Quiz moved back to Draft mode.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to unpublish quiz.");
    } finally {
      setSavingMode(null);
    }
  };

  const inputClass =
    "bg-[#FFFDF5] border-2 border-[#0F3D2E] rounded-[10px] text-[#0F3D2E] font-medium focus-visible:ring-[#0F3D2E]";

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-col gap-4 rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] p-5 shadow-[6px_6px_0_#0F3D2E] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onCancel}
            className="gap-1.5 border-2 border-[#0F3D2E] bg-[#E3F9EE] font-bold text-[#0F3D2E] hover:bg-[#FFE94A]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-xl font-extrabold text-[#0F3D2E]">
              {isEditing ? `Editing: ${initialDetail?.quiz.title}` : "Author New Quiz"}
            </h2>
            <p className="text-xs font-medium text-[#0F3D2E]/70">
              {isLocked
                ? "Read-only: Live & concluded quizzes are locked to protect participant attempts."
                : isPublished
                ? "Scheduled (Published) — edits save safely before launch window opens."
                : "Draft mode — save anytime, then publish once all answer keys are verified."}
            </p>
          </div>
        </div>

        {!isLocked && (
          <div className="flex flex-wrap items-center gap-2">
            {isPublished && (
              <Button
                type="button"
                variant="outline"
                disabled={savingMode !== null}
                onClick={handleUnpublish}
                className="gap-1.5 border-2 border-[#0F3D2E] bg-[#FFFDF5] font-bold text-[#0F3D2E] shadow-[3px_3px_0_#0F3D2E] hover:bg-[#FFE94A]/40"
              >
                {savingMode === "unpublish" && <Loader2 className="h-4 w-4 animate-spin" />}
                Move to Draft
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={savingMode !== null}
              onClick={() => handleSave("draft")}
              className="gap-1.5 border-2 border-[#0F3D2E] bg-[#E3F9EE] font-bold text-[#0F3D2E] shadow-[3px_3px_0_#0F3D2E] hover:bg-[#FFE94A]"
            >
              {savingMode === "draft" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {isPublished ? "Save Changes" : "Save Draft"}
            </Button>
            {!isPublished && (
              <Button
                type="button"
                disabled={savingMode !== null}
                onClick={() => handleSave("publish")}
                className="gap-1.5 border-2 border-[#0F3D2E] bg-[#FFE94A] font-extrabold text-[#0F3D2E] shadow-[4px_4px_0_#0F3D2E] hover:bg-[#FFE94A]/90"
              >
                {savingMode === "publish" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Rocket className="h-4 w-4" />
                )}
                Save &amp; Publish
              </Button>
            )}
          </div>
        )}
      </div>

      {isLocked && (
        <div className="flex items-center gap-3 rounded-[14px] border-2 border-[#0F3D2E] bg-[#FFE94A]/40 p-4 text-xs font-bold text-[#0F3D2E] shadow-[4px_4px_0_#0F3D2E]">
          <Lock className="h-5 w-5 shrink-0" />
          <span>
            This quiz has already started or ended while published. Database policies prevent
            editing questions or answer keys once live to ensure leaderboard integrity.
          </span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-[14px] border-2 border-[#E5484D] bg-[#FFEAEA] p-4 text-xs font-bold text-[#E5484D] shadow-[4px_4px_0_#E5484D]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Quiz Metadata Form */}
      <div className="rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] p-6 shadow-[8px_8px_0_#0F3D2E] space-y-5">
        <h3 className="font-[family-name:var(--font-display)] text-lg font-extrabold text-[#0F3D2E]">
          1. Quiz Details &amp; Schedule
        </h3>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="quiz-title" className="text-xs font-extrabold uppercase text-[#0F3D2E]">
              Title *
            </Label>
            <Input
              id="quiz-title"
              value={title}
              disabled={isLocked}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., System Design Fundamentals"
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="quiz-category" className="text-xs font-extrabold uppercase text-[#0F3D2E]">
              Category
            </Label>
            <Input
              id="quiz-category"
              value={category}
              disabled={isLocked}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="e.g., Web Development, Databases, Security"
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="quiz-description" className="text-xs font-extrabold uppercase text-[#0F3D2E]">
              Description
            </Label>
            <textarea
              id="quiz-description"
              rows={2}
              value={description}
              disabled={isLocked}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short summary displayed on the quiz discovery card..."
              className={`w-full p-2.5 text-sm ${inputClass}`}
            />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="quiz-instructions" className="text-xs font-extrabold uppercase text-[#0F3D2E]">
              Instructions
            </Label>
            <textarea
              id="quiz-instructions"
              rows={2}
              value={instructions}
              disabled={isLocked}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Rules and guidance shown before starting..."
              className={`w-full p-2.5 text-sm ${inputClass}`}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="quiz-duration" className="text-xs font-extrabold uppercase text-[#0F3D2E]">
              Total Duration (Minutes) *
            </Label>
            <Input
              id="quiz-duration"
              type="number"
              min={1}
              value={durationMinutes}
              disabled={isLocked}
              onChange={(e) => setDurationMinutes(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="quiz-marks" className="text-xs font-extrabold uppercase text-[#0F3D2E]">
                Marks / Q *
              </Label>
              <Input
                id="quiz-marks"
                type="number"
                min={1}
                value={marksPerQuestion}
                disabled={isLocked}
                onChange={(e) => setMarksPerQuestion(e.target.value)}
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="quiz-spq" className="text-xs font-extrabold uppercase text-[#0F3D2E]">
                Sec / Q *
              </Label>
              <Input
                id="quiz-spq"
                type="number"
                min={5}
                value={secondsPerQuestion}
                disabled={isLocked}
                onChange={(e) => setSecondsPerQuestion(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="quiz-starts" className="text-xs font-extrabold uppercase text-[#0F3D2E]">
              Starts At *
            </Label>
            <Input
              id="quiz-starts"
              type="datetime-local"
              value={startsAt}
              disabled={isLocked}
              onChange={(e) => setStartsAt(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="quiz-ends" className="text-xs font-extrabold uppercase text-[#0F3D2E]">
              Ends At *
            </Label>
            <Input
              id="quiz-ends"
              type="datetime-local"
              value={endsAt}
              disabled={isLocked}
              onChange={(e) => setEndsAt(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>

        <label className="flex w-fit cursor-pointer items-center gap-2.5 rounded-[10px] border-2 border-[#0F3D2E] bg-[#E3F9EE] px-3.5 py-2 text-xs font-bold text-[#0F3D2E]">
          <input
            type="checkbox"
            checked={isFeatured}
            disabled={isLocked}
            onChange={(e) => setIsFeatured(e.target.checked)}
            className="h-4 w-4 accent-[#0F3D2E]"
          />
          Feature this quiz in highlights
        </label>
      </div>

      {/* Questions & Options Builder */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-[family-name:var(--font-display)] text-lg font-extrabold text-[#0F3D2E]">
              2. Questions &amp; Answer Keys ({questions.length})
            </h3>
            <p className="text-xs font-medium text-[#0F3D2E]/70">
              Each published question requires at least 2 options and exactly 1 verified correct answer.
            </p>
          </div>
          {!isLocked && (
            <Button
              type="button"
              onClick={addQuestion}
              className="gap-1.5 border-2 border-[#0F3D2E] bg-[#FFE94A] font-extrabold text-[#0F3D2E] shadow-[3px_3px_0_#0F3D2E] hover:bg-[#FFE94A]/90"
            >
              <Plus className="h-4 w-4" />
              Add Question
            </Button>
          )}
        </div>

        {questions.map((question, qIndex) => (
          <div
            key={`q-${qIndex}`}
            className="rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] p-5 shadow-[6px_6px_0_#0F3D2E] space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-[#0F3D2E]/20 pb-3">
              <span className="inline-flex items-center rounded-full border-2 border-[#0F3D2E] bg-[#FFE94A] px-3 py-0.5 text-xs font-extrabold text-[#0F3D2E]">
                Question {qIndex + 1}
              </span>

              {!isLocked && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={qIndex === 0}
                    onClick={() => moveQuestion(qIndex, -1)}
                    aria-label={`Move question ${qIndex + 1} up`}
                    className="h-8 w-8 border-2 border-[#0F3D2E] p-0 text-[#0F3D2E]"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={qIndex === questions.length - 1}
                    onClick={() => moveQuestion(qIndex, 1)}
                    aria-label={`Move question ${qIndex + 1} down`}
                    className="h-8 w-8 border-2 border-[#0F3D2E] p-0 text-[#0F3D2E]"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={questions.length <= 1}
                    onClick={() => removeQuestion(qIndex)}
                    aria-label={`Delete question ${qIndex + 1}`}
                    className="h-8 gap-1 px-2 text-xs font-bold text-[#E5484D] hover:bg-[#E5484D]/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </Button>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-extrabold uppercase text-[#0F3D2E]">
                Question Prompt *
              </Label>
              <textarea
                rows={2}
                value={question.text}
                disabled={isLocked}
                onChange={(e) => updateQuestion(qIndex, { text: e.target.value })}
                placeholder={`Enter question ${qIndex + 1}...`}
                className={`w-full p-2.5 text-sm ${inputClass}`}
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-extrabold uppercase text-[#0F3D2E]">
                  Options (Click check to mark the 1 correct answer)
                </Label>
                {!isLocked && question.options.length < 6 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => addOption(qIndex)}
                    className="h-7 gap-1 border border-[#0F3D2E] bg-[#E3F9EE] text-xs font-bold text-[#0F3D2E]"
                  >
                    <Plus className="h-3 w-3" />
                    Add Option
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {question.options.map((opt, oIndex) => (
                  <div
                    key={`q-${qIndex}-opt-${oIndex}`}
                    className={`flex items-center gap-2 rounded-[10px] border-2 p-2 transition-colors ${
                      opt.isCorrect
                        ? "border-[#0F3D2E] bg-[#E3F9EE] shadow-[2px_2px_0_#0F3D2E]"
                        : "border-[#0F3D2E]/30 bg-[#FFFDF5]"
                    }`}
                  >
                    <button
                      type="button"
                      disabled={isLocked}
                      onClick={() => setCorrectOption(qIndex, oIndex)}
                      aria-label={`Mark option ${oIndex + 1} as correct`}
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-[#0F3D2E] transition-colors ${
                        opt.isCorrect
                          ? "bg-[#0F3D2E] text-[#FFE94A]"
                          : "bg-[#FFFDF5] text-[#0F3D2E]/40 hover:bg-[#FFE94A]/40"
                      }`}
                      title={opt.isCorrect ? "Correct answer" : "Mark as correct answer"}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </button>

                    <Input
                      value={opt.text}
                      disabled={isLocked}
                      onChange={(e) => updateOptionText(qIndex, oIndex, e.target.value)}
                      placeholder={`Option ${String.fromCharCode(65 + oIndex)}`}
                      className="h-8 border-0 bg-transparent px-1 text-sm font-bold text-[#0F3D2E] shadow-none focus-visible:ring-0"
                    />

                    {!isLocked && question.options.length > 2 && (
                      <button
                        type="button"
                        onClick={() => removeOption(qIndex, oIndex)}
                        aria-label={`Remove option ${oIndex + 1}`}
                        className="rounded p-1 text-[#E5484D] hover:bg-[#E5484D]/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-extrabold uppercase text-[#0F3D2E]">
                Solution Explanation (Shown post-submission)
              </Label>
              <Input
                value={question.explanation ?? ""}
                disabled={isLocked}
                onChange={(e) => updateQuestion(qIndex, { explanation: e.target.value })}
                placeholder="Optional explanation revealed after submission..."
                className={inputClass}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
