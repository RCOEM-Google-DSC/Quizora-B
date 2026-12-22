"use client";

import { ShieldCheck, User as UserIcon } from "lucide-react";
import {
  type AuthRoleMode,
  buildAuthPortalHref,
  resolveInitialAuthRoleMode,
} from "@/lib/auth-redirect";

export { type AuthRoleMode, buildAuthPortalHref, resolveInitialAuthRoleMode };

interface AuthRoleToggleProps {
  roleMode: AuthRoleMode;
  onChange: (mode: AuthRoleMode) => void;
  context: "login" | "register";
}

export function AuthRoleToggle({ roleMode, onChange, context }: AuthRoleToggleProps) {
  const actionLabel = context === "login" ? "Sign in as" : "Sign up as";

  return (
    <div className="mb-5 space-y-2">
      <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#0F3D2E]/70">
        {actionLabel}
      </p>
      <div
        role="group"
        aria-label={actionLabel}
        className="grid grid-cols-2 gap-2 rounded-[14px] border-2 border-[#0F3D2E] bg-[#FFF8DC] p-1 shadow-[3px_3px_0_#0F3D2E]"
      >
        <button
          type="button"
          aria-pressed={roleMode === "user"}
          onClick={() => onChange("user")}
          className={`flex items-center justify-center gap-2 rounded-[10px] px-3 py-2 text-xs font-extrabold transition-all sm:text-sm ${
            roleMode === "user"
              ? "border-2 border-[#0F3D2E] bg-[#FFE94A] text-[#0F3D2E] shadow-[2px_2px_0_#0F3D2E]"
              : "border-2 border-transparent text-[#0F3D2E]/70 hover:text-[#0F3D2E]"
          }`}
        >
          <UserIcon className="h-4 w-4 shrink-0" />
          User
        </button>

        <button
          type="button"
          aria-pressed={roleMode === "admin"}
          onClick={() => onChange("admin")}
          className={`flex items-center justify-center gap-2 rounded-[10px] px-3 py-2 text-xs font-extrabold transition-all sm:text-sm ${
            roleMode === "admin"
              ? "border-2 border-[#0F3D2E] bg-[#0F3D2E] text-[#FFE94A] shadow-[2px_2px_0_#FFE94A]"
              : "border-2 border-transparent text-[#0F3D2E]/70 hover:text-[#0F3D2E]"
          }`}
        >
          <ShieldCheck className="h-4 w-4 shrink-0" />
          Admin
        </button>
      </div>
    </div>
  );
}
