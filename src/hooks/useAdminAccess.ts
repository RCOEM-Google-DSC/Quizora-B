"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { UserRole } from "@/types";

interface AdminAccessState {
  role: UserRole | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  loading: boolean;
}

export function useAdminAccess(): AdminAccessState {
  const { isAuthenticated, user, isLoading: authLoading } = useAuth();
  const [resolved, setResolved] = useState<{
    userId: string | null;
    role: UserRole | null;
    isAdmin: boolean;
    isSuperAdmin: boolean;
  }>({
    userId: null,
    role: null,
    isAdmin: false,
    isSuperAdmin: false,
  });

  useEffect(() => {
    let active = true;

    async function fetchAdminRole(userId: string) {
      try {
        const res = await fetch("/api/admin/me");
        const json = await res.json();
        if (active && res.ok && json.success && json.data) {
          setResolved({
            userId,
            role: json.data.role ?? null,
            isAdmin: Boolean(json.data.isAdmin),
            isSuperAdmin: Boolean(json.data.isSuperAdmin),
          });
        }
      } catch {
        if (active) {
          setResolved({
            userId,
            role: null,
            isAdmin: false,
            isSuperAdmin: false,
          });
        }
      }
    }

    if (!authLoading && isAuthenticated && user?.id) {
      void fetchAdminRole(user.id);
    }

    return () => {
      active = false;
    };
  }, [authLoading, isAuthenticated, user?.id]);

  if (authLoading) {
    return { role: null, isAdmin: false, isSuperAdmin: false, loading: true };
  }

  if (!isAuthenticated || !user) {
    return { role: null, isAdmin: false, isSuperAdmin: false, loading: false };
  }

  const isMatched = resolved.userId === user.id;
  return {
    role: isMatched ? resolved.role : null,
    isAdmin: isMatched ? resolved.isAdmin : false,
    isSuperAdmin: isMatched ? resolved.isSuperAdmin : false,
    loading: !isMatched,
  };
}
