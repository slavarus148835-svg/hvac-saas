import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { workspaceItems, workspaceActive, WorkspaceNav } from "../components/WorkspaceNavigation";
import { WorkspaceOverview } from "../components/WorkspaceOverview";
import { getSafePostLoginPath } from "../lib/safeRedirect";
import { getSafeTelegramPostAuthReturnPath, resolvePostAuthRedirectPath } from "../lib/telegramPostAuthRedirect";
import { isTelegramMiniApp, waitForTelegramWebApp } from "../lib/telegramMiniApp";

assert.deepEqual(workspaceItems("web").map(x=>x.label), workspaceItems("telegram").map(x=>x.label));
assert.equal(workspaceActive("web", "/billing"), "profile");
assert.equal(workspaceActive("telegram", "/tg/models"), "price");
for (const mode of ["web", "telegram"] as const) {
  const items = workspaceItems(mode);
  const html = renderToStaticMarkup(<><WorkspaceNav mode={mode} pathname={items[1].href}/><WorkspaceOverview mode={mode}/></>);
  for (const it of items) assert.ok(html.includes('href="'+it.href+'"'), "missing link "+it.href);
  assert.equal((html.match(/aria-current="page"/g) || []).length, 1);
  assert.doesNotMatch(html, /href="\/ai"/);
}
assert.equal(getSafePostLoginPath(null), "/dashboard");
assert.equal(getSafePostLoginPath("/calculator"), "/calculator");
assert.equal(getSafePostLoginPath("/history?x=1"), "/history?x=1");
assert.equal(getSafePostLoginPath("/login?next=/calculator"), "/dashboard");
assert.equal(getSafePostLoginPath("/\\external.example"), "/dashboard");
assert.equal(getSafeTelegramPostAuthReturnPath(null), "/tg/workspace");
assert.equal(getSafeTelegramPostAuthReturnPath("/tg/calculator"), "/tg/calculator");
assert.equal(getSafeTelegramPostAuthReturnPath("/dashboard"), "/tg/workspace");
assert.equal(resolvePostAuthRedirectPath({registrationSource:"telegram_mini_app"}), "/dashboard");
const mock = { Telegram: { WebApp: { initData: "", ready(){} } }, setTimeout };
Object.assign(globalThis,{window:mock});
assert.equal(isTelegramMiniApp(), false);
assert.equal(await waitForTelegramWebApp({maxAttempts:1}), null);
mock.Telegram.WebApp.initData = "auth_date=fixture&hash=fixture";
assert.equal(isTelegramMiniApp(), true);
assert.equal(await waitForTelegramWebApp({maxAttempts:1}), mock.Telegram.WebApp);
console.log("Workspace route and Telegram detection fixtures passed");
