"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { tgHapticButtonTap } from "@/lib/telegramHaptic";

export type WorkspaceMode = "web" | "telegram";
type IconName = "home" | "calculator" | "history" | "price" | "profile" | "arrow" | "models" | "info";

export function WorkspaceIcon({ name, size = 22 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    home: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
    calculator: <><rect x="5" y="2.5" width="14" height="19" rx="2"/><path d="M8 6h8M8 10h2m4 0h2m-8 4h2m4 0h2m-8 4h2m4 0h2"/></>,
    history: <><path d="M3 11a9 9 0 1 1 2 7.5M3 5v6h6M12 7v5l3 2"/></>,
    price: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></>,
    profile: <><circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></>,
    arrow: <path d="M5 12h14m-6-6 6 6-6 6"/>,
    models: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M7 13h10M7 20h10"/></>,
    info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export function workspaceItems(mode: WorkspaceMode) {
  const tg = mode === "telegram";
  return [
    { key: "home", label: "Главная", icon: "home", href: tg ? "/tg/workspace" : "/dashboard" },
    { key: "calculator", label: "Расчёт", icon: "calculator", href: tg ? "/tg/calculator" : "/calculator" },
    { key: "history", label: "История", icon: "history", href: tg ? "/tg/history" : "/history" },
    { key: "price", label: "Прайс", icon: "price", href: tg ? "/tg/price" : "/pricing" },
    { key: "profile", label: "Профиль", icon: "profile", href: tg ? "/tg/cabinet" : "/profile" },
  ] as const;
}

export function workspaceActive(mode: WorkspaceMode, path: string): string | undefined {
  if (mode === "web" && (path === "/billing" || path === "/partner")) return "profile";
  if (mode === "telegram" && path === "/tg/models") return "price";
  return workspaceItems(mode).find(it => path === it.href || path.startsWith(it.href + "/"))?.key;
}

export function WorkspaceNav({ mode, pathname }: { mode: WorkspaceMode; pathname: string }) {
  const active = workspaceActive(mode, pathname);
  return (
    <nav className={"tc-navigation tc-navigation--" + mode} aria-label="Основное меню">
      <div className="tc-navigation-brand">
        <span className="tc-mark" aria-hidden="true">T.</span>
        <span>TANEEV<span className="tc-brand-dot">.</span>CLIMATE</span>
      </div>
      <div className="tc-nav-items">
        {workspaceItems(mode).map(it =>
          <Link key={it.key} href={it.href} className={"tc-nav-item" + (active === it.key ? " is-active" : "")}
            aria-current={active === it.key ? "page" : undefined}
            prefetch={false} onClick={mode === "telegram" ? tgHapticButtonTap : undefined}>
            <WorkspaceIcon name={it.icon}/>
            <span>{it.label}</span>
          </Link>
        )}
      </div>
      {mode === "web" && <Link href="/about" className="tc-nav-about"><WorkspaceIcon name="info" size={18}/> О сервисе</Link>}
    </nav>
  );
}

export function WorkspaceFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/dashboard";
  return <div className="tc-workspace-frame">
    <WorkspaceNav mode="web" pathname={pathname}/>
    <div className="tc-workspace-content">{children}</div>
  </div>;
}
