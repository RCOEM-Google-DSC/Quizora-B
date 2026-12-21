"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { QuizEditor } from "@/components/admin/QuizEditor";
import { RoleManager } from "@/components/admin/RoleManager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  FileText,
  HelpCircle,
  Loader2,
  Lock,
  Plus,
  Rocket,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import type {
  AdminQuizDetail,
  AdminQuizSummary,
  QuizLifecycleStatus,
} from "@/types/admin";

type ConsoleTab = "quizzes" | "roles";
type StatusFilter = "all" | QuizLifecycleStatus;

const STATUS_BADGE: Record<QuizLifecycleStatus, { label: string; className: string }> = {
  draft: {
    label: "DRAFT",
    className: "bg-[#FFFDF5] text-[#0F3D2E] border-2 border-dashed border-[#0F3D2E]",
  },
  upcoming: {
    label: "UPCOMING",
    className: "bg-[#FFE94A] text-[#0F3D2E] border-2 border-[#0F3D2E]",
  },
  live: {
    label: "LIVE",
    className: "bg-[#E3F9EE] text-[#0F3D2E] border-2 border-[#0F3D2E]",
  },
  finished: {
    label: "ENDED",
    className: "bg-[#E5E7EB] text-[#374151] border-2 border-[#0F3D2E]",
  },
};

export function AdminConsoleView() {
  const { isAuthenticated, user } = useAuth();
  const { role, isAdmin, isSuperAdmin, loading: roleLoading } = useAdminAccess();

  const [activeTab, setActiveTab] = useState<ConsoleTab>("quizzes");
  const [quizzes, setQuizzes] = useState<AdminQuizSummary[]>([]);
  const [quizzesLoading, setQuizzesLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [editorMode, setEditorMode] = useState<"closed" | "create" | "edit">("closed");
  const [editingDetail, setEditingDetail] = useState<AdminQuizDetail | null>(null);
  const [loadingQuizId, setLoadingQuizId] = useState<string | null>(null);
  const [actionQuizId, setActionQuizId] = useState<string | null>(null);
  const [quizToDelete, setQuizToDelete] = useState<AdminQuizSummary | null>(null);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const fetchQuizzes = useCallback(async () => {
    setQuizzesLoading(true);
    try {
      const res = await fetch("/api/admin/quizzes");
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load admin quiz catalog.");
      }
      setQuizzes(Array.isArray(json.data) ? json.data : []);
    } catch (err: unknown) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to load admin quiz catalog.",
      });
    } finally {
      setQuizzesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    const id = queueMicrotask(() => {
      void fetchQuizzes();
    });
    void id;
  }, [fetchQuizzes, isAdmin]);

  const counts = useMemo(() => {
    return {
      all: quizzes.length,
      draft: quizzes.filter((q) => q.status === "draft").length,
      upcoming: quizzes.filter((q) => q.status === "upcoming").length,
      live: quizzes.filter((q) => q.status === "live").length,
      finished: quizzes.filter((q) => q.status === "finished").length,
    };
  }, [quizzes]);

  const filteredQuizzes = useMemo(() => {
    return quizzes.filter((q) => {
      const matchesStatus = statusFilter === "all" || q.status === statusFilter;
      const needle = searchQuery.toLowerCase();
      const matchesSearch =
        q.title.toLowerCase().includes(needle) ||
        q.category.toLowerCase().includes(needle) ||
        q.description.toLowerCase().includes(needle);
      return matchesStatus && matchesSearch;
    });
  }, [quizzes, statusFilter, searchQuery]);

  const handleOpenCreate = () => {
    setBanner(null);
    setEditingDetail(null);
    setEditorMode("create");
  };

  const handleOpenEdit = async (quizId: string) => {
    setBanner(null);
    setLoadingQuizId(quizId);
    try {
      const res = await fetch(`/api/admin/quizzes/${quizId}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to open quiz editor.");
      }
      setEditingDetail(json.data);
      setEditorMode("edit");
    } catch (err: unknown) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to load quiz details.",
      });
    } finally {
      setLoadingQuizId(null);
    }
  };

  const handleTogglePublish = async (quiz: AdminQuizSummary, publish: boolean) => {
    setBanner(null);
    setActionQuizId(quiz.id);
    try {
      const res = await fetch(`/api/admin/quizzes/${quiz.id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publish }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update publish status.");
      }
      setBanner({
        type: "success",
        text: publish
          ? `"${quiz.title}" is now published!`
          : `"${quiz.title}" moved back to Drafts.`,
      });
      await fetchQuizzes();
    } catch (err: unknown) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to update publish status.",
      });
    } finally {
      setActionQuizId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!quizToDelete) return;
    const target = quizToDelete;
    setQuizToDelete(null);
    setActionQuizId(target.id);
    setBanner(null);

    try {
      const res = await fetch(`/api/admin/quizzes/${target.id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to delete quiz.");
      }
      setBanner({ type: "success", text: `Deleted "${target.title}".` });
      await fetchQuizzes();
    } catch (err: unknown) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to delete quiz.",
      });
    } finally {
      setActionQuizId(null);
    }
  };

  const handleEditorSaved = async (_saved: AdminQuizDetail, message: string) => {
    setEditorMode("closed");
    setEditingDetail(null);
    setBanner({ type: "success", text: message });
    await fetchQuizzes();
  };

  if (roleLoading) {
    return (
      <div className="flex min-h-[calc(100vh-10rem)] items-center justify-center">
        <div className="rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] p-8 text-center shadow-[9px_9px_0_#0F3D2E]">
          <Loader2 className="mx-auto mb-3 h-9 w-9 animate-spin text-[#0F3D2E]" />
          <p className="font-[family-name:var(--font-display)] text-lg font-extrabold text-[#0F3D2E]">
            Verifying Admin Access...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="container mx-auto max-w-md px-4 py-16 text-center">
        <div className="rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] p-8 shadow-[9px_9px_0_#0F3D2E] text-[#0F3D2E]">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#0F3D2E] bg-[#FFE94A] shadow-[3px_3px_0_#0F3D2E]">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-extrabold">
            Sign In Required
          </h1>
          <p className="mt-2 mb-6 text-sm font-medium text-[#0F3D2E]/75">
            Please sign in with an authorized host or admin account to open the Admin Console.
          </p>
          <Link href="/login?redirect=/admin">
            <Button className="border-2 border-[#0F3D2E] bg-[#FFE94A] font-extrabold text-[#0F3D2E] shadow-[3px_3px_0_#0F3D2E]">
              Sign In to Admin Console
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="container mx-auto max-w-md px-4 py-16 text-center">
        <div className="rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] p-8 shadow-[9px_9px_0_#0F3D2E] text-[#0F3D2E]">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#0F3D2E] bg-[#FFEAEA] shadow-[3px_3px_0_#0F3D2E]">
            <ShieldAlert className="h-7 w-7 text-[#E5484D]" />
          </div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-extrabold">
            Admin Privileges Required
          </h1>
          <p className="mt-2 mb-4 text-sm font-medium text-[#0F3D2E]/75">
            Your current role (<code className="rounded bg-[#E3F9EE] px-1.5 py-0.5 font-mono">{role || "participant"}</code>) does not have quiz authoring permissions. Ask a <code className="rounded bg-[#E3F9EE] px-1.5 py-0.5 font-mono">super_admin</code> to grant you <code className="rounded bg-[#E3F9EE] px-1.5 py-0.5 font-mono">quiz_host</code> or <code className="rounded bg-[#E3F9EE] px-1.5 py-0.5 font-mono">quiz_admin</code> access.
          </p>
          <Link href="/quizzes">
            <Button className="border-2 border-[#0F3D2E] bg-[#FFE94A] font-extrabold text-[#0F3D2E] shadow-[3px_3px_0_#0F3D2E]">
              Browse Available Quizzes
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-7xl space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <span className="inline-flex items-center gap-2 rounded-full border-2 border-dashed border-[#0F3D2E] bg-[#FFFDF5] px-4 py-1 text-xs font-bold text-[#0F3D2E] -rotate-1 shadow-[2px_2px_0_#0F3D2E]">
            <Sparkles className="h-3.5 w-3.5" />
            Authoring &amp; Governance • Role: {role}
          </span>
          <h1 className="font-[family-name:var(--font-display)] text-3xl font-extrabold tracking-tight text-[#0F3D2E] sm:text-4xl">
            Quizora Admin Console
          </h1>
          <p className="max-w-2xl text-sm font-medium text-[#0F3D2E]/80">
            Create drafts, author questions and answer keys, schedule publication windows, and manage team access roles.
          </p>
        </div>

        {/* Navigation Switcher Tabs */}
        <div className="flex w-fit rounded-[12px] border-[2.5px] border-[#0F3D2E] bg-[#FFFDF5] p-1 shadow-[4px_4px_0_#0F3D2E]">
          <button
            type="button"
            onClick={() => {
              setActiveTab("quizzes");
            }}
            className={`flex items-center gap-2 rounded-[8px] px-4 py-2 text-xs font-extrabold transition-all ${
              activeTab === "quizzes"
                ? "border border-[#0F3D2E] bg-[#FFE94A] text-[#0F3D2E] shadow-[2px_2px_0_#0F3D2E]"
                : "text-[#0F3D2E]/70 hover:text-[#0F3D2E]"
            }`}
          >
            <BookOpen className="h-4 w-4" />
            Quizzes &amp; Authoring
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("roles");
              setEditorMode("closed");
            }}
            className={`flex items-center gap-2 rounded-[8px] px-4 py-2 text-xs font-extrabold transition-all ${
              activeTab === "roles"
                ? "border border-[#0F3D2E] bg-[#FFE94A] text-[#0F3D2E] shadow-[2px_2px_0_#0F3D2E]"
                : "text-[#0F3D2E]/70 hover:text-[#0F3D2E]"
            }`}
          >
            <Users className="h-4 w-4" />
            Manage Roles
            {isSuperAdmin && (
              <ShieldCheck className="h-3.5 w-3.5 text-[#1F9D6B]" />
            )}
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-[14px] border-2 p-4 text-xs font-bold shadow-[4px_4px_0_#0F3D2E] ${
            banner.type === "success"
              ? "border-[#0F3D2E] bg-[#E3F9EE] text-[#0F3D2E]"
              : "border-[#E5484D] bg-[#FFEAEA] text-[#E5484D]"
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="font-extrabold underline hover:opacity-80"
          >
            Dismiss
          </button>
        </div>
      )}

      {activeTab === "roles" ? (
        <RoleManager isSuperAdmin={isSuperAdmin} currentUserId={user?.id ?? null} />
      ) : editorMode !== "closed" ? (
        <QuizEditor
          key={editingDetail?.quiz.id ?? "new-quiz"}
          initialDetail={editingDetail}
          onCancel={() => {
            setEditorMode("closed");
            setEditingDetail(null);
          }}
          onSaved={handleEditorSaved}
        />
      ) : (
        <div className="space-y-6">
          {/* Summary Stats */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            {[
              { label: "Total Quizzes", value: counts.all, bg: "bg-[#FFFDF5]" },
              { label: "Drafts", value: counts.draft, bg: "bg-[#FFFDF5]" },
              { label: "Scheduled", value: counts.upcoming, bg: "bg-[#FFE94A]/40" },
              { label: "Live Now", value: counts.live, bg: "bg-[#E3F9EE]" },
              { label: "Concluded", value: counts.finished, bg: "bg-[#FFFDF5]" },
            ].map((stat) => (
              <div
                key={stat.label}
                className={`rounded-[14px] border-[2.5px] border-[#0F3D2E] ${stat.bg} p-4 shadow-[4px_4px_0_#0F3D2E]`}
              >
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#0F3D2E]/70">
                  {stat.label}
                </div>
                <div className="mt-1 font-[family-name:var(--font-display)] text-2xl font-extrabold text-[#0F3D2E]">
                  {stat.value}
                </div>
              </div>
            ))}
          </div>

          {/* Search, Filter & Create Button */}
          <div className="flex flex-col gap-4 rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] p-5 shadow-[6px_6px_0_#0F3D2E] lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0F3D2E]/60" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search quizzes by title, category, or description..."
                className="border-2 border-[#0F3D2E] bg-[#FFFDF5] pl-10 text-sm font-medium text-[#0F3D2E]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap rounded-[10px] border-2 border-[#0F3D2E] bg-[#E3F9EE] p-1 text-xs">
                {(["all", "draft", "upcoming", "live", "finished"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`rounded-[7px] px-2.5 py-1 font-bold capitalize transition-all ${
                      statusFilter === st
                        ? "border border-[#0F3D2E] bg-[#FFE94A] text-[#0F3D2E] shadow-[2px_2px_0_#0F3D2E]"
                        : "text-[#0F3D2E]/70 hover:text-[#0F3D2E]"
                    }`}
                  >
                    {st} ({counts[st]})
                  </button>
                ))}
              </div>

              <Button
                type="button"
                onClick={handleOpenCreate}
                className="gap-2 border-2 border-[#0F3D2E] bg-[#FFE94A] font-extrabold text-[#0F3D2E] shadow-[4px_4px_0_#0F3D2E] hover:bg-[#FFE94A]/90"
              >
                <Plus className="h-4 w-4" />
                Create New Quiz
              </Button>
            </div>
          </div>

          {/* Quiz Cards Grid */}
          {quizzesLoading ? (
            <div className="flex flex-col items-center justify-center py-20 text-[#0F3D2E]">
              <Loader2 className="mb-3 h-9 w-9 animate-spin" />
              <p className="text-sm font-bold">Loading quizzes...</p>
            </div>
          ) : filteredQuizzes.length === 0 ? (
            <div className="rounded-[18px] border-[3px] border-dashed border-[#0F3D2E] bg-[#FFFDF5] p-12 text-center shadow-[6px_6px_0_#0F3D2E] text-[#0F3D2E]">
              <FileText className="mx-auto mb-3 h-10 w-10 text-[#0F3D2E]/40" />
              <h3 className="font-[family-name:var(--font-display)] text-xl font-extrabold">
                No Quizzes Found
              </h3>
              <p className="mx-auto mt-1 mb-5 max-w-md text-sm font-medium text-[#0F3D2E]/70">
                {quizzes.length === 0
                  ? "Start authoring by creating your first draft quiz with questions and answer keys."
                  : "Try clearing your search or status filter."}
              </p>
              <Button
                type="button"
                onClick={handleOpenCreate}
                className="gap-2 border-2 border-[#0F3D2E] bg-[#FFE94A] font-extrabold text-[#0F3D2E] shadow-[3px_3px_0_#0F3D2E]"
              >
                <Plus className="h-4 w-4" />
                Create First Quiz
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {filteredQuizzes.map((quiz) => {
                const badge = STATUS_BADGE[quiz.status];
                const isBusy = actionQuizId === quiz.id || loadingQuizId === quiz.id;

                return (
                  <div
                    key={quiz.id}
                    className="flex flex-col justify-between rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] p-5 shadow-[7px_7px_0_#0F3D2E] text-[#0F3D2E]"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full border-2 border-[#0F3D2E] bg-[#FFFDF5] px-2.5 py-0.5 text-xs font-bold capitalize shadow-[2px_2px_0_#0F3D2E]">
                          {quiz.category}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold shadow-[2px_2px_0_#0F3D2E] ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>

                      <h3 className="font-[family-name:var(--font-display)] text-xl font-extrabold leading-snug">
                        {quiz.title}
                      </h3>

                      <p className="line-clamp-2 text-xs font-medium text-[#0F3D2E]/75">
                        {quiz.description || "No description provided."}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 border-t-2 border-dashed border-[#0F3D2E]/20 pt-3 text-xs font-bold text-[#0F3D2E]/80">
                        <span className="flex items-center gap-1">
                          <HelpCircle className="h-3.5 w-3.5" />
                          {quiz.questionCount} Qs
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          {Math.round(quiz.durationSeconds / 60)} min
                        </span>
                        <span className="font-mono text-[11px]">
                          +{quiz.marksPerQuestion} pts/Q
                        </span>
                      </div>
                    </div>

                    <div className="mt-5 flex flex-wrap items-center gap-2 pt-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleOpenEdit(quiz.id)}
                        className="flex-1 gap-1.5 border-2 border-[#0F3D2E] bg-[#E3F9EE] font-bold text-[#0F3D2E] shadow-[2px_2px_0_#0F3D2E] hover:bg-[#FFE94A]"
                      >
                        {loadingQuizId === quiz.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : quiz.canEdit ? (
                          <Edit3 className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                        {quiz.canEdit ? "Edit" : "View"}
                      </Button>

                      {quiz.status === "draft" && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleTogglePublish(quiz, true)}
                          className="gap-1.5 border-2 border-[#0F3D2E] bg-[#FFE94A] font-extrabold text-[#0F3D2E] shadow-[2px_2px_0_#0F3D2E] hover:bg-[#FFE94A]/90"
                        >
                          {actionQuizId === quiz.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Rocket className="h-3.5 w-3.5" />
                          )}
                          Publish
                        </Button>
                      )}

                      {quiz.status === "upcoming" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleTogglePublish(quiz, false)}
                          className="gap-1 border-2 border-[#0F3D2E] bg-[#FFFDF5] text-xs font-bold text-[#0F3D2E] shadow-[2px_2px_0_#0F3D2E]"
                        >
                          Unpublish
                        </Button>
                      )}

                      {(quiz.status === "live" || quiz.status === "finished") && (
                        <Link href={`/leaderboard?quizId=${quiz.id}`}>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="gap-1 border-2 border-[#0F3D2E] bg-[#FFFDF5] text-xs font-bold text-[#0F3D2E] shadow-[2px_2px_0_#0F3D2E]"
                          >
                            <Trophy className="h-3.5 w-3.5" />
                            Ranks
                          </Button>
                        </Link>
                      )}

                      {quiz.canEdit && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => setQuizToDelete(quiz)}
                          aria-label={`Delete ${quiz.title}`}
                          className="px-2 text-[#E5484D] hover:bg-[#E5484D]/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(quizToDelete)} onOpenChange={(open) => !open && setQuizToDelete(null)}>
        <DialogContent className="rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] text-[#0F3D2E] shadow-[9px_9px_0_#0F3D2E]">
          <DialogHeader>
            <DialogTitle className="font-[family-name:var(--font-display)] text-xl font-extrabold">
              Delete &quot;{quizToDelete?.title}&quot;?
            </DialogTitle>
            <DialogDescription className="text-sm font-medium text-[#0F3D2E]/80">
              This will permanently remove the quiz along with all of its questions and options.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setQuizToDelete(null)}
              className="border-2 border-[#0F3D2E] font-bold text-[#0F3D2E]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleConfirmDelete}
              className="border-2 border-[#0F3D2E] bg-[#E5484D] font-extrabold text-[#FFFDF5] shadow-[3px_3px_0_#0F3D2E] hover:bg-[#E5484D]/90"
            >
              Delete Quiz
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
