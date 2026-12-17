"use client";

import { usePathname } from "next/navigation";
import { WorkspaceNav } from "@/components/WorkspaceNavigation";

export default function TgMiniAppNav() {
  const pathname = usePathname() || "/tg/workspace";
  return <WorkspaceNav mode="telegram" pathname={pathname}/>;
}
