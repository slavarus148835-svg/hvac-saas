import assert from "node:assert/strict";
import { checkUserAccess } from "../lib/checkAccess";
import { hasAccess } from "../lib/access";
import { evaluateMiniAppSubscriptionAccess } from "../lib/server/evaluateMiniAppSubscriptionAccess";
import { evaluateMiniAppAccessGate } from "../lib/server/telegram/evaluateMiniAppAccessGate";
import { resolveTgProtectedPhase } from "../lib/miniAppAccessGate";
const now=Date.now(), day=86400000;
for (const [data,allowed] of [
  [{plan:"trial",createdAt:now-day,trialDays:15},true],
  [{plan:"trial",createdAt:now-16*day,trialDays:15},false],
  [{plan:"trial",createdAt:now-21*day,trialEndsAt:now+day},true],
  [{plan:"standard",paidUntil:now+day},true],
  [{plan:"standard",paidUntil:now-day},false],
  [{plan:"trial",createdAt:now-day,blocked:true},false],
  [{plan:"trial"},false],
] as [Record<string,unknown>,boolean][]) {
  assert.equal(checkUserAccess(data),allowed);
  assert.equal(hasAccess(data,"calculator"),allowed);
  assert.equal(evaluateMiniAppSubscriptionAccess(data).allowed,allowed);
}
const linked={email:"test@example.invalid",emailVerifiedByCode:true,telegramUserId:"123"};
assert.equal(evaluateMiniAppAccessGate("real-test-uid",linked).allowed,true);
assert.equal(evaluateMiniAppAccessGate("tg_123",linked).allowed,false);
assert.equal(evaluateMiniAppAccessGate("real-test-uid",{...linked,emailVerifiedByCode:false}).allowed,false);
const profile={uid:"real-test-uid",email:"test@example.invalid",telegramUserId:"123"};
const expired={allowed:false,reason:"subscription_expired" as const,emailVerifiedByCode:true,subscriptionAllowed:false};
assert.equal(resolveTgProtectedPhase({hasInitData:true,profile,access:expired,pendingRegistration:false}),"subscription_expired");
assert.equal(resolveTgProtectedPhase({hasInitData:true,profile,access:expired,pendingRegistration:false,requireSubscription:false}),"ready");
console.log("Web and Mini App access fixture checks passed");