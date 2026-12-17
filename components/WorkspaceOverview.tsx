"use client";

import Link from "next/link";
import { WorkspaceIcon, workspaceItems, type WorkspaceMode } from "@/components/WorkspaceNavigation";

export function WorkspaceOverview({ mode }: { mode: WorkspaceMode }) {
  const tg = mode === "telegram";
  const items = workspaceItems(mode);
  return <section className="tc-overview" aria-labelledby="tc-workspace-heading">
    <header className="tc-overview-header">
      <div className="tc-overview-brand"><span className="tc-mark">T.</span> TANEEV<span className="tc-brand-dot">.</span>CLIMATE</div>
      <h1 id="tc-workspace-heading">Инструменты мастера</h1>
    </header>
    <Link className="tc-tool-primary" href={items[1].href} prefetch={false}>
      <div className="tc-tool-top"><span className="tc-tool-icon"><WorkspaceIcon name="calculator" size={26}/></span><WorkspaceIcon name="arrow"/></div>
      <h2>Калькулятор монтажа</h2>
      <p>Расчёт стоимости работ, материалов и оборудования.</p>
      <span className="tc-tool-action">Создать расчёт <WorkspaceIcon name="arrow" size={17}/></span>
    </Link>
    <div className="tc-tool-grid">
      <Link className="tc-tool-secondary" href={items[2].href} prefetch={false}>
        <span className="tc-tool-icon"><WorkspaceIcon name="history"/></span>
        <h2>История</h2><p>Сохранённые сметы</p>
      </Link>
      <Link className="tc-tool-secondary" href={items[3].href} prefetch={false}>
        <span className="tc-tool-icon"><WorkspaceIcon name="price"/></span>
        <h2>Мой прайс</h2><p>Личные расценки</p>
      </Link>
      {tg && <Link className="tc-tool-secondary" href="/tg/models" prefetch={false}>
        <span className="tc-tool-icon"><WorkspaceIcon name="models"/></span>
        <h2>Модели</h2><p>Модели оборудования</p>
      </Link>}
      {tg && <Link className="tc-tool-secondary" href="/tg/about" prefetch={false}>
        <span className="tc-tool-icon"><WorkspaceIcon name="info"/></span>
        <h2>О сервисе</h2><p>Информация и контакты</p>
      </Link>}
    </div>
  </section>;
}
