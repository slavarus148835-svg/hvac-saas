"use client";

import { TgProtectedMiniApp } from "@/components/tg/TgProtectedMiniApp";
import TgMiniAppNav from "@/app/tg/components/TgMiniAppNav";
import { WorkspaceOverview } from "@/components/WorkspaceOverview";

export default function TelegramWorkspacePage() {
  return <TgProtectedMiniApp requireSubscription={false}>
    <main className="tc-tg-workspace">
      <WorkspaceOverview mode="telegram"/>
      <TgMiniAppNav/>
    </main>
  </TgProtectedMiniApp>;
}
