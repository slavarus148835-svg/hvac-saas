import assert from "node:assert/strict";
import fs from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium } from "@playwright/test";
import { WorkspaceNav } from "../components/WorkspaceNavigation";
import { WorkspaceOverview } from "../components/WorkspaceOverview";
import type { WorkspaceMode } from "../components/WorkspaceNavigation";
const css = fs.readFileSync("app/globals.css", "utf8");
const browser = await chromium.launch({channel:"chrome", headless:true});
try {
  for (const [mode, width, height] of [
    ["web",1440,900], ["web",390,844], ["web",320,640], ["telegram",390,844],
  ] as [WorkspaceMode,number,number][]) {
    const page = await browser.newPage({viewport:{width,height}});
    const nav = <WorkspaceNav mode={mode} pathname={mode==="web"?"/dashboard":"/tg/workspace"}/>;
    const overview = <WorkspaceOverview mode={mode}/>;
    const body = mode==="web" ?
      <div className="tc-workspace-frame">{nav}<div className="tc-workspace-content"><div style={{maxWidth:920,margin:"auto",padding:"12px 16px"}}>{overview}</div></div></div> :
      <main className="tc-tg-workspace">{overview}{nav}</main>;
    await page.setContent("<!DOCTYPE html><html lang='ru'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><style>"+css+"</style></head><body>"+renderToStaticMarkup(body)+"</body></html>");
    const rect = await page.locator(".tc-navigation").boundingBox();
    assert.ok(rect);
    const overflow = await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
    assert.equal(overflow,false,"horizontal overflow "+mode+" "+width);
    assert.equal(await page.locator(".tc-nav-item").count(),5);
    for (const link of await page.locator(".tc-nav-item").all()) {
      const b=await link.boundingBox();
      assert.ok(b && b.height>=44 && b.x>=0 && b.x+b.width<=width+1 && b.y+b.height<=height+1,"menu item out of bounds");
    }
    if(width>=900 && mode==="web") assert.equal(rect.width,224);
    else assert.ok(Math.abs(rect.y+rect.height-height)<2,"bottom menu not anchored");
    await page.close();
    console.log("LAYOUT_OK",mode,width,height);
  }
} finally {await browser.close();}