"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { UserRole } from "@/types";
import type { AdminUserProfile } from "@/types/admin";

interface RoleManagerProps {
  isSuperAdmin: boolean;
  currentUserId: string | null;
}

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; badgeClass: string }> = [
  {
    value: "participant",
    label: "Participant",
    badgeClass: "bg-[#FFFDF5] text-[#0F3D2E] border-[#0F3D2E]/40",
  },
  {
    value: "quiz_host",
    label: "Quiz Host",
    badgeClass: "bg-[#E3F9EE] text-[#0F3D2E] border-[#0F3D2E]",
  },
  {
    value: "quiz_admin",
    label: "Quiz Admin",
    badgeClass: "bg-[#FFE94A] text-[#0F3D2E] border-[#0F3D2E]",
  },
  {
    value: "super_admin",
    label: "Super Admin",
    badgeClass: "bg-[#0F3D2E] text-[#FFE94A] border-[#0F3D2E]",
  },
];

export function RoleManager({ isSuperAdmin, currentUserId }: RoleManagerProps) {
  const [users, setUsers] = useState<AdminUserProfile[]>([]);
  const [loading, setLoading] = useState(isSuperAdmin);
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<UserRole | "all">("all");
  const [pendingRoles, setPendingRoles] = useState<Record<string, UserRole>>({});
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!isSuperAdmin) return;
    let active = true;

    async function loadUsers() {
      try {
        const res = await fetch("/api/admin/roles");
        const json = await res.json();
        if (active && res.ok && json.success && Array.isArray(json.data)) {
          setUsers(json.data);
        } else if (active && !res.ok) {
          setFeedback({ type: "error", text: json.error || "Failed to load user profiles." });
        }
      } catch (err: unknown) {
        if (active) {
          setFeedback({
            type: "error",
            text: err instanceof Error ? err.message : "Failed to load user profiles.",
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadUsers();
    return () => {
      active = false;
    };
  }, [isSuperAdmin]);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        u.username.toLowerCase().includes(q) ||
        (u.fullName || "").toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q);
      const matchesRole = roleFilter === "all" || u.role === roleFilter;
      return matchesSearch && matchesRole;
    });
  }, [users, searchQuery, roleFilter]);

  const handleUpdateRole = async (targetUser: AdminUserProfile) => {
    const chosenRole = pendingRoles[targetUser.id] ?? targetUser.role;
    if (chosenRole === targetUser.role) return;

    setSavingUserId(targetUser.id);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/roles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: targetUser.id, role: chosenRole }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update role.");
      }

      setUsers((prev) =>
        prev.map((u) => (u.id === targetUser.id ? { ...u, role: chosenRole } : u))
      );
      setPendingRoles((prev) => {
        const next = { ...prev };
        delete next[targetUser.id];
        return next;
      });
      setFeedback({
        type: "success",
        text: `Updated ${targetUser.fullName || targetUser.username}'s role to ${chosenRole}.`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to update role.",
      });
    } finally {
      setSavingUserId(null);
    }
  };

  if (!isSuperAdmin) {
    return (
      <div className="rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] p-10 text-center shadow-[9px_9px_0_#0F3D2E] text-[#0F3D2E]">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#0F3D2E] bg-[#FFE94A] shadow-[3px_3px_0_#0F3D2E]">
          <ShieldAlert className="h-7 w-7 text-[#0F3D2E]" />
        </div>
        <h3 className="font-[family-name:var(--font-display)] text-xl font-extrabold">
          Super Admin Restricted
        </h3>
        <p className="mx-auto mt-2 max-w-md text-sm font-medium text-[#0F3D2E]/75">
          Only users with the <code className="rounded bg-[#E3F9EE] px-1.5 py-0.5 font-mono">super_admin</code> role can view and reassign platform roles.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-[14px] border-2 p-4 text-xs font-bold shadow-[4px_4px_0_#0F3D2E] ${
            feedback.type === "success"
              ? "border-[#0F3D2E] bg-[#E3F9EE] text-[#0F3D2E]"
              : "border-[#E5484D] bg-[#FFEAEA] text-[#E5484D]"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Search & Role Filter */}
      <div className="flex flex-col gap-3 rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] p-5 shadow-[6px_6px_0_#0F3D2E] sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0F3D2E]/60" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search users by name, username, or user ID..."
            className="border-2 border-[#0F3D2E] bg-[#FFFDF5] pl-10 text-sm font-medium text-[#0F3D2E]"
          />
        </div>

        <div className="flex flex-wrap rounded-[10px] border-2 border-[#0F3D2E] bg-[#E3F9EE] p-1 text-xs">
          {(["all", "super_admin", "quiz_admin", "quiz_host", "participant"] as const).map(
            (r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleFilter(r)}
                className={`rounded-[7px] px-2.5 py-1 font-bold transition-all ${
                  roleFilter === r
                    ? "border border-[#0F3D2E] bg-[#FFE94A] text-[#0F3D2E] shadow-[2px_2px_0_#0F3D2E]"
                    : "text-[#0F3D2E]/70 hover:text-[#0F3D2E]"
                }`}
              >
                {r === "all" ? `All (${users.length})` : r}
              </button>
            )
          )}
        </div>
      </div>

      {/* Users Table */}
      <div className="overflow-hidden rounded-[18px] border-[3px] border-[#0F3D2E] bg-[#FFFDF5] shadow-[9px_9px_0_#0F3D2E]">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 text-[#0F3D2E]">
            <Loader2 className="mb-3 h-8 w-8 animate-spin" />
            <p className="text-sm font-bold">Loading user profiles...</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-b-2 border-[#0F3D2E] bg-[#E3F9EE] hover:bg-[#E3F9EE]">
                  <TableHead className="text-xs font-extrabold text-[#0F3D2E]">User</TableHead>
                  <TableHead className="text-xs font-extrabold text-[#0F3D2E]">Username</TableHead>
                  <TableHead className="text-xs font-extrabold text-[#0F3D2E]">Current Role</TableHead>
                  <TableHead className="pr-6 text-right text-xs font-extrabold text-[#0F3D2E]">
                    Assign Role
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredUsers.map((u) => {
                  const selectedRole = pendingRoles[u.id] ?? u.role;
                  const hasChanged = selectedRole !== u.role;
                  const badge =
                    ROLE_OPTIONS.find((opt) => opt.value === u.role) ?? ROLE_OPTIONS[0];
                  const isSelf = u.id === currentUserId;

                  return (
                    <TableRow
                      key={u.id}
                      className="border-b border-[#0F3D2E]/20 hover:bg-[#E3F9EE]/30"
                    >
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8 border-2 border-[#0F3D2E]">
                            <AvatarFallback className="bg-[#FFE94A] text-xs font-black text-[#0F3D2E]">
                              {(u.fullName || u.username).charAt(0).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div>
                            <div className="flex items-center gap-2 text-sm font-bold text-[#0F3D2E]">
                              <span>{u.fullName || u.username}</span>
                              {isSelf && (
                                <span className="rounded-full border border-[#0F3D2E] bg-[#FFE94A] px-2 py-0.5 text-[10px] font-extrabold">
                                  YOU
                                </span>
                              )}
                            </div>
                            <p className="font-mono text-[10px] text-[#0F3D2E]/60">{u.id}</p>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="font-mono text-xs font-bold text-[#0F3D2E]/80">
                        @{u.username}
                      </TableCell>

                      <TableCell>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${badge.badgeClass}`}
                        >
                          <ShieldCheck className="h-3 w-3" />
                          {badge.label}
                        </span>
                      </TableCell>

                      <TableCell className="pr-6 text-right">
                        <div className="inline-flex items-center gap-2">
                          <select
                            aria-label={`Role for ${u.username}`}
                            value={selectedRole}
                            disabled={savingUserId === u.id}
                            onChange={(e) =>
                              setPendingRoles((prev) => ({
                                ...prev,
                                [u.id]: e.target.value as UserRole,
                              }))
                            }
                            className="h-8 rounded-[8px] border-2 border-[#0F3D2E] bg-[#FFFDF5] px-2 text-xs font-bold text-[#0F3D2E] focus:outline-none"
                          >
                            {ROLE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <Button
                            size="sm"
                            disabled={!hasChanged || savingUserId === u.id}
                            onClick={() => handleUpdateRole(u)}
                            className="h-8 border-2 border-[#0F3D2E] bg-[#FFE94A] text-xs font-extrabold text-[#0F3D2E] shadow-[2px_2px_0_#0F3D2E] hover:bg-[#FFE94A]/90 disabled:opacity-40"
                          >
                            {savingUserId === u.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              "Apply"
                            )}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}

                {filteredUsers.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="h-28 text-center text-sm font-bold text-[#0F3D2E]/70">
                      No matching users found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
