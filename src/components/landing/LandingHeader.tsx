"use client";

import Link from "next/link";
import { LogOut, ShieldCheck, User } from "lucide-react";
import QuizoraMark from "../intro/QuizoraMark";
import s from "./landing.module.css";
import { useAuth } from "@/context/AuthContext";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function LandingHeader() {
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const { isAdmin } = useAdminAccess();

  return (
    <header className={s.header}>
      <Link href="/" className={s.brand} aria-label="Quizora home">
        <QuizoraMark size={44} className={s.brandMark} />
        <span className={s.brandName}>quizora</span>
        <span className={s.brandTag}>-B</span>
      </Link>

      <nav className={s.nav} aria-label="Primary">
        <Link href="/quizzes" className={`${s.navLink} hidden sm:inline`}>
          Quizzes
        </Link>
        <Link href="/leaderboard" className={`${s.navLink} hidden sm:inline`}>
          Leaderboard
        </Link>

        {isLoading ? (
          <div
            aria-hidden="true"
            className="h-9 w-24 animate-pulse rounded-[10px] border-2 border-[#0F3D2E]/20 bg-[#0F3D2E]/10"
          />
        ) : isAuthenticated && user ? (
          <>
            <Link href="/profile" className={s.navLink}>
              Profile
            </Link>
            {isAdmin && (
              <Link href="/admin" className={s.navLink}>
                Admin
              </Link>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Account menu"
                className="relative flex h-10 w-10 items-center justify-center rounded-full border-2 border-[#0F3D2E] bg-[#FFE94A] text-[#0F3D2E] shadow-[2px_2px_0_#0F3D2E] transition-transform hover:scale-105 focus:outline-none"
              >
                <Avatar className="h-8 w-8">
                  <AvatarFallback className="bg-[#FFE94A] font-black text-[#0F3D2E]">
                    {user.name.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-56 rounded-[12px] border-[2.5px] border-[#0F3D2E] bg-[#FFFDF5] text-[#0F3D2E] shadow-[5px_5px_0_#0F3D2E]"
              >
                <div className="flex items-center gap-2 p-2">
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-bold text-[#0F3D2E]">{user.name}</p>
                    <p className="truncate font-mono text-xs text-[#0F3D2E]/70">
                      {user.email}
                    </p>
                  </div>
                </div>
                <DropdownMenuSeparator className="bg-[#0F3D2E]/20" />
                <Link href="/profile">
                  <DropdownMenuItem className="flex cursor-pointer items-center rounded-lg font-bold hover:bg-[#FFE94A] focus:bg-[#FFE94A]">
                    <User className="mr-2 h-4 w-4" />
                    My Profile &amp; History
                  </DropdownMenuItem>
                </Link>
                {isAdmin && (
                  <Link href="/admin">
                    <DropdownMenuItem className="flex cursor-pointer items-center rounded-lg font-bold hover:bg-[#FFE94A] focus:bg-[#FFE94A]">
                      <ShieldCheck className="mr-2 h-4 w-4" />
                      Admin Console
                    </DropdownMenuItem>
                  </Link>
                )}
                <DropdownMenuSeparator className="bg-[#0F3D2E]/20" />
                <DropdownMenuItem
                  onClick={logout}
                  className="cursor-pointer rounded-lg font-bold text-[#E5484D] hover:bg-[#E5484D]/10 focus:text-[#E5484D]"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  Logout
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : (
          <>
            <Link href="/login" className={s.navLink}>
              Login
            </Link>
            <Link href="/register" className={s.navCta}>
              Sign Up
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}
