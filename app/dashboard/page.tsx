"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { WorkspaceFrame } from "@/components/WorkspaceNavigation";
import { WorkspaceOverview } from "@/components/WorkspaceOverview";
import { onAuthStateChanged, signOut, User } from "firebase/auth";
import {
  collection,
  doc,
  getDocFromServer,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { resolveAuthUser } from "@/lib/resolveAuthUser";
import {
  SESSION_EMAIL_JUST_VERIFIED_KEY,
  VERIFY_EMAIL_PATH,
  needsEmailCodeVerification,
  syncUserAuthMirrorToFirestore,
} from "@/lib/emailVerification";
import {
  checkUserAccess,
  getFeatureTitle,
  hasFeatureAccess,
  type FeatureKey,
} from "@/lib/checkAccess";
import { buildLoginRedirectUrl } from "@/lib/safeRedirect";
import {
  cabinetAccessStatusLabel,
  cabinetAccessUntilLabel,
} from "@/lib/cabinetSubscriptionDisplay";
import {
  cabinetBadgeLabel,
  cabinetNearExpirySoftParagraphs,
  cabinetBillingPrimaryCtaLabel,
  cabinetPostExpiryPriceLine,
  cabinetShowsBillingNavigation,
  cabinetShowsPaidNearExpirySoftBlock,
  cabinetShowsPaidExpiredHardBlock,
  cabinetShowsPaidAccessUntilRow,
  cabinetShowsTrialEndDateRow,
  cabinetShowsTrialExpiredHardBlock,
  cabinetShowsTrialNearExpirySoftBlock,
  getCabinetSubscriptionUiState,
} from "@/lib/subscriptionVisibility";
import {
  firestoreTimeToMs,
  isPaidActive,
  isTrialExpired,
  paidDaysRemainingWhileActive,
  trialDaysRemaining,
  trialEndsMs,
  type UserTrialFields,
} from "@/lib/trialSubscription";
import { canShowReferral } from "@/lib/partner/canShowReferral";
import { tryAttachPartnerManagerFromStorage } from "@/lib/partner/clientAttachPartnerManager";
import { tryAttachReferralFromStorage } from "@/lib/partner/clientAttachReferral";
import { isTelegramMiniApp } from "@/lib/telegramMiniApp";
import { TelegramMiniAppLinkBlock } from "@/components/telegram/TelegramMiniAppLinkBlock";

type ProfileData = UserTrialFields & {
  uid?: string;
  email?: string;
  name?: string;
  phone?: string;
  emailVerifiedByCode?: boolean;
  telegramUserId?: string;
  telegramUsername?: string;
};

type FeatureCard = {
  key: FeatureKey;
  href: string;
  title: string;
  text: string;
};

const featureCards: FeatureCard[] = [
  { key: "profile", href: "/profile", title: "Профиль", text: "Имя, телефон, контакты" },
  { key: "pricing", href: "/pricing", title: "Прайс", text: "Личные цены на работы" },
  { key: "calculator", href: "/calculator", title: "Калькулятор", text: "Расчёт на объекте" },
  { key: "history", href: "/history", title: "История расчётов", text: "Все автосохранённые расчёты" },
  { key: "billing", href: "/billing", title: "Срок в сервисе", text: "Только когда пора продлить" },
];

export default function DashboardPage() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [verifiedWelcome, setVerifiedWelcome] = useState(false);
  const [showPaymentReturnBanner, setShowPaymentReturnBanner] = useState(false);
  const [paymentVerifyMessage, setPaymentVerifyMessage] = useState<string | null>(null);
  const [hasSavedCalculation, setHasSavedCalculation] = useState<boolean | null>(null);
  const router = useRouter();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    if (p.get("payment") === "success") {
      const urlPid = p.get("PaymentId") || p.get("paymentId");
      const urlOid = p.get("OrderId") || p.get("orderId");
      if (urlPid && urlOid) {
        try {
          sessionStorage.setItem(
            "hvac_tbank_checkout",
            JSON.stringify({
              paymentId: String(urlPid),
              orderId: String(urlOid),
            })
          );
        } catch {
          /* */
        }
      } else if (urlPid) {
        try {
          const raw = sessionStorage.getItem("hvac_tbank_checkout");
          if (raw) {
            const o = JSON.parse(raw) as { orderId?: string };
            if (o.orderId) {
              sessionStorage.setItem(
                "hvac_tbank_checkout",
                JSON.stringify({
                  paymentId: String(urlPid),
                  orderId: String(o.orderId),
                })
              );
            }
          }
        } catch {
          /* */
        }
      }
      queueMicrotask(() => {
        setShowPaymentReturnBanner(true);
        window.history.replaceState({}, "", "/dashboard");
      });
    }
  }, []);

  useEffect(() => {
    if (!showPaymentReturnBanner || !user) return;

    let cancelled = false;

    const verify = async () => {
      let raw: string | null = null;
      try {
        raw = sessionStorage.getItem("hvac_tbank_checkout");
      } catch {
        if (!cancelled) {
          setPaymentVerifyMessage(
            "Не удалось прочитать данные оплаты. Обновите страницу или откройте раздел «Срок в сервисе»."
          );
        }
        return;
      }

      let paymentId = "";
      let orderId = "";
      if (raw) {
        try {
          const o = JSON.parse(raw) as { paymentId?: string; orderId?: string };
          paymentId = String(o.paymentId || "");
          orderId = String(o.orderId || "");
        } catch {
          if (!cancelled) setPaymentVerifyMessage("Некорректные данные сессии оплаты.");
          return;
        }
      }

      console.log("[payment] dashboard verify start", {
        hasSessionCheckout: Boolean(raw),
        paymentId: paymentId || null,
        orderId: orderId || null,
      });

      for (let attempt = 0; attempt < 3; attempt++) {
        if (cancelled) return;
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, 5000));
        }
        if (cancelled) return;

        setPaymentVerifyMessage("Платёж обрабатывается…");

        try {
          const idToken = await user.getIdToken();
          console.log("[payment] dashboard check-payment request", {
            attempt: attempt + 1,
            hasBearer: Boolean(idToken),
            paymentId: paymentId || null,
            orderId: orderId || null,
          });
          const res = await fetch("/api/tbank/check-payment", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ paymentId, orderId }),
          });
          const data = (await res.json()) as {
            confirmed?: boolean;
            pending?: boolean;
            reason?: string;
            error?: string;
            alreadyProcessed?: boolean;
          };
          if (cancelled) return;

          console.log("[payment] dashboard check-payment response", {
            status: res.status,
            confirmed: Boolean(data.confirmed),
            pending: Boolean(data.pending),
            reason: data.reason || null,
            error: data.error || null,
          });

          if (!res.ok) {
            setPaymentVerifyMessage(data.error || `Ошибка ${res.status}`);
            return;
          }

          if (data.confirmed) {
            setPaymentVerifyMessage("Оплата успешно завершена. Доступ открыт.");
            try {
              sessionStorage.removeItem("hvac_tbank_checkout");
            } catch {
              /* */
            }
            const userRef = doc(db, "users", user.uid);
            const snap = await getDocFromServer(userRef);
            if (snap.exists()) {
              setProfile(snap.data() as ProfileData);
            }
            return;
          }

          if (data.pending && attempt < 2) {
            continue;
          }

          setPaymentVerifyMessage(
            data.error ||
              "Платёж пока не подтверждён банком. Обновите страницу позже или проверьте статус в биллинге."
          );
          return;
        } catch {
          if (!cancelled) {
            setPaymentVerifyMessage("Ошибка проверки оплаты. Обновите страницу.");
          }
          return;
        }
      }
    };

    void verify();
    return () => {
      cancelled = true;
    };
  }, [showPaymentReturnBanner, user]);

  useEffect(() => {
    if (typeof window === "undefined" || !user) return;
    if (sessionStorage.getItem(SESSION_EMAIL_JUST_VERIFIED_KEY) === "1") {
      sessionStorage.removeItem(SESSION_EMAIL_JUST_VERIFIED_KEY);
      queueMicrotask(() => {
        setVerifiedWelcome(true);
      });
    }
  }, [user]);

  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;
    const u = auth.currentUser;
    if (!u || u.uid !== uid) return;
    void tryAttachReferralFromStorage(uid, () => u.getIdToken());
    void tryAttachPartnerManagerFromStorage(
      uid,
      () => u.getIdToken(),
      isTelegramMiniApp() ? "telegram_miniapp" : "web"
    );
  }, [user?.uid]);

  useEffect(() => {
    if (!user?.uid) {
      queueMicrotask(() => {
        setHasSavedCalculation(null);
      });
      return;
    }
    const q = query(
      collection(db, "calculationHistory"),
      where("uid", "==", user.uid),
      limit(1)
    );
    const unsub = onSnapshot(
      q,
      (snap) => setHasSavedCalculation(!snap.empty),
      () => setHasSavedCalculation(null)
    );
    return () => unsub();
  }, [user?.uid]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (userFromObserver) => {
      const currentUser = await resolveAuthUser(userFromObserver);
      if (!currentUser) {
        setUser(null);
        router.replace(buildLoginRedirectUrl("/dashboard"));
        return;
      }

      setUser(currentUser);

      try {
        try {
          await syncUserAuthMirrorToFirestore(currentUser);
        } catch {
          /* не блокируем кабинет при временной ошибке Firestore */
        }

        const userRef = doc(db, "users", currentUser.uid);
        const userSnap = await getDocFromServer(userRef);

        const gateProfile = userSnap.exists() ? userSnap.data() : null;
        if (needsEmailCodeVerification(currentUser, gateProfile)) {
          setUser(null);
          router.replace(`${VERIFY_EMAIL_PATH}?reason=access_blocked`);
          return;
        }

        if (!userSnap.exists()) {
          const stamp = new Date().toISOString();
          const newProfile: ProfileData = {
            uid: currentUser.uid,
            email: currentUser.email || "",
            name: "",
            phone: "",
            blocked: false,
            plan: "trial",
            subscriptionStatus: "trial_pending",
            trialDays: 15,
          };

          await setDoc(userRef, {
            ...newProfile,
            emailVerified: currentUser.emailVerified,
            emailVerifiedByCode: false,
            createdAt: stamp,
            updatedAt: stamp,
          });

          setProfile(newProfile);
          return;
        }

        const data = userSnap.data() as ProfileData;

        const patch: Partial<ProfileData> = {};
        let needsPatch = false;

        if (typeof data.blocked !== "boolean") {
          patch.blocked = false;
          needsPatch = true;
        }
        if (!data.plan) {
          patch.plan = "trial";
          needsPatch = true;
        }
        if (typeof data.name !== "string") {
          patch.name = "";
          needsPatch = true;
        }
        if (typeof data.phone !== "string") {
          patch.phone = "";
          needsPatch = true;
        }

        if (needsPatch) {
          await updateDoc(userRef, {
            ...patch,
            updatedAt: new Date().toISOString(),
          });

          const refreshedSnap = await getDocFromServer(userRef);
          if (refreshedSnap.exists()) {
            setProfile(refreshedSnap.data() as ProfileData);
          } else {
            setProfile({ ...data, ...patch });
          }
        } else {
          setProfile(data);
        }
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        alert("Ошибка загрузки кабинета: " + msg);
      }
    });

    return () => unsubscribe();
  }, [router]);

  const handleLogout = async () => {
    await signOut(auth);
    router.replace("/login");
  };

  const handleOpenFeature = (feature: FeatureCard) => {
    if (!profile) return;

    if (hasFeatureAccess(profile, feature.key)) {
      router.push(feature.href);
      return;
    }

    if (
      feature.key !== "billing" &&
      isTrialExpired(profile) &&
      !isPaidActive(profile)
    ) {
      router.push("/billing?reason=expired_trial");
      return;
    }

    const featureTitle = getFeatureTitle(feature.key);

    router.push(
      `/no-access?feature=${encodeURIComponent(
        featureTitle
      )}&required=${encodeURIComponent(
        "ACCESS"
      )}&reason=${encodeURIComponent(
        "Этот раздел сейчас недоступен. Когда откроется возможность продления срока, воспользуйтесь ей в соответствующем разделе."
      )}`
    );
  };

  const accessOk = useMemo(() => checkUserAccess(profile), [profile]);
  const uiState = useMemo(
    () => getCabinetSubscriptionUiState(profile),
    [profile]
  );
  const trialLeft = profile ? trialDaysRemaining(profile) : null;
  const paidLeft = profile ? paidDaysRemainingWhileActive(profile) : null;
  const salesActive = useMemo(() => cabinetShowsBillingNavigation(profile), [profile]);
  const trialNearSoft = useMemo(
    () => cabinetShowsTrialNearExpirySoftBlock(profile),
    [profile]
  );
  const paidNearSoft = useMemo(
    () => cabinetShowsPaidNearExpirySoftBlock(profile),
    [profile]
  );
  const trialExpiredHard = useMemo(
    () => cabinetShowsTrialExpiredHardBlock(profile),
    [profile]
  );
  const paidExpiredHard = useMemo(
    () => cabinetShowsPaidExpiredHardBlock(profile),
    [profile]
  );
  const visibleFeatureCards = useMemo(
    () => featureCards.filter((c) => c.key === "profile" || (c.key === "billing" && salesActive)),
    [salesActive]
  );
  const trialEndLabel =
    profile && trialEndsMs(profile) > 0
      ? new Date(trialEndsMs(profile)).toLocaleString("ru-RU")
      : null;
  const paidUntilMs = profile ? firestoreTimeToMs(profile.paidUntil) : 0;

  if (!user) {
    return <div style={loadingStyle}>Загрузка...</div>;
  }

  return (
    <WorkspaceFrame><div style={pageStyle}>
      <WorkspaceOverview mode="web"/>
      {showPaymentReturnBanner ? (
        <div
          style={{
            marginBottom: "12px",
            padding: "14px 16px",
            borderRadius: "14px",
            background:
              paymentVerifyMessage?.includes("успешно") || (profile && isPaidActive(profile))
                ? "#ecfdf5"
                : paymentVerifyMessage?.includes("Ошибка") ||
                    paymentVerifyMessage?.includes("Нет данных") ||
                    paymentVerifyMessage?.includes("Некорректные")
                  ? "#fef2f2"
                  : "#f0fdf4",
            border: `1px solid ${
              paymentVerifyMessage?.includes("успешно") || (profile && isPaidActive(profile))
                ? "#bbf7d0"
                : paymentVerifyMessage?.includes("Ошибка") ||
                    paymentVerifyMessage?.includes("Нет данных") ||
                    paymentVerifyMessage?.includes("Некорректные")
                  ? "#fecaca"
                  : "#86efac"
            }`,
            color:
              paymentVerifyMessage?.includes("Ошибка") ||
              paymentVerifyMessage?.includes("Нет данных") ||
              paymentVerifyMessage?.includes("Некорректные")
                ? "#991b1b"
                : "#166534",
            fontSize: "15px",
            lineHeight: 1.45,
            fontWeight: 600,
          }}
        >
          {paymentVerifyMessage ? (
            paymentVerifyMessage
          ) : profile && isPaidActive(profile) ? (
            <>Оплата прошла. Подписка активна — полный доступ ко всем разделам включён.</>
          ) : (
            <>Проверяем оплату…</>
          )}
        </div>
      ) : null}

      {trialNearSoft && trialLeft !== null ? (
        <div
          style={{
            marginBottom: "12px",
            padding: "14px 16px",
            borderRadius: "14px",
            background: "#f0f9ff",
            border: "1px solid #bae6fd",
            color: "#92400e",
            fontSize: "15px",
            lineHeight: 1.45,
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: "6px" }}>Срок доступа скоро закончится</div>
          <div style={{ color: "#78350f", marginBottom: "8px" }}>
            Осталось {trialLeft}{" "}
            {trialLeft === 1 ? "день" : trialLeft < 5 ? "дня" : "дней"} полного доступа к разделам.
          </div>
          {cabinetNearExpirySoftParagraphs().map((line) => (
            <div key={line} style={{ color: "#78350f", marginBottom: "6px" }}>
              {line}
            </div>
          ))}
        </div>
      ) : null}

      {paidNearSoft && paidLeft !== null ? (
        <div
          style={{
            marginBottom: "12px",
            padding: "14px 16px",
            borderRadius: "14px",
            background: "#fffbeb",
            border: "1px solid #fde68a",
            color: "#92400e",
            fontSize: "15px",
            lineHeight: 1.45,
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: "6px" }}>Срок доступа скоро закончится</div>
          <div style={{ color: "#78350f", marginBottom: "8px" }}>
            Осталось {paidLeft}{" "}
            {paidLeft === 1 ? "день" : paidLeft < 5 ? "дня" : "дней"} до паузы в доступе к разделам.
          </div>
          {cabinetNearExpirySoftParagraphs().map((line) => (
            <div key={`p-${line}`} style={{ color: "#78350f", marginBottom: "6px" }}>
              {line}
            </div>
          ))}
        </div>
      ) : null}

      {trialExpiredHard ? (
        <div
          style={{
            marginBottom: "12px",
            padding: "14px 16px",
            borderRadius: "14px",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            fontSize: "15px",
            lineHeight: 1.45,
            fontWeight: 600,
          }}
        >
          <div style={{ marginBottom: "8px" }}>
            Срок доступа к разделам завершён. Чтобы снова открыть калькулятор и
            остальные инструменты, оформите доступ.
          </div>
          <div style={{ fontWeight: 700 }}>{cabinetPostExpiryPriceLine()}</div>
        </div>
      ) : null}

      {paidExpiredHard ? (
        <div
          style={{
            marginBottom: "12px",
            padding: "14px 16px",
            borderRadius: "14px",
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            fontSize: "15px",
            lineHeight: 1.45,
            fontWeight: 600,
          }}
        >
          <div style={{ marginBottom: "8px" }}>Срок полного доступа истёк. Оформите доступ снова.</div>
          <div style={{ fontWeight: 700 }}>{cabinetPostExpiryPriceLine()}</div>
        </div>
      ) : null}

      {verifiedWelcome ? (
        <div
          style={{
            marginBottom: "12px",
            padding: "14px 16px",
            borderRadius: "14px",
            background: "#ecfdf5",
            border: "1px solid #bbf7d0",
            color: "#166534",
            fontSize: "15px",
            fontWeight: 600,
            display: "flex",
            flexWrap: "wrap",
            gap: "12px",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span>
            Аккаунт успешно подтверждён: почта проверена, доступ к разделам сервиса открыт.
          </span>
          <button
            type="button"
            onClick={() => setVerifiedWelcome(false)}
            style={{
              padding: "8px 14px",
              borderRadius: "10px",
              border: "1px solid #166534",
              background: "#fff",
              color: "#166534",
              fontWeight: 700,
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            Понятно
          </button>
        </div>
      ) : null}

      {profile &&
      hasFeatureAccess(profile, "calculator") &&
      hasSavedCalculation === false ? (
        <div
          style={{
            marginBottom: "16px",
            padding: "20px 18px",
            borderRadius: "18px",
            background: "linear-gradient(135deg,#eff6ff 0%,#fff 55%)",
            border: "1px solid #93c5fd",
            boxShadow: "0 10px 28px rgba(37,99,235,0.12)",
          }}
        >
          <div style={{ fontSize: "20px", fontWeight: 800, color: "#1e3a8a", marginBottom: "8px", lineHeight: 1.25 }}>
            Сделайте первый расчёт за 1 минуту
          </div>
          <div style={{ fontSize: "15px", color: "#374151", marginBottom: "16px", lineHeight: 1.45 }}>
            Откройте калькулятор, задайте мощность и тип монтажа — расчёт сохранится сам, когда укажете имя клиента или
            контакт.
          </div>
          <button
            type="button"
            onClick={() => router.push("/calculator")}
            style={activationCalculatorCtaBtn}
          >
            Открыть калькулятор
          </button>
        </div>
      ) : null}

      <div style={topCard}>
        <div style={topHeader}>
          <div>
            <div style={smallLabel}>Аккаунт</div>
            <h2 style={titleStyle}>Ваш доступ</h2>
          </div>

          <div
            style={{
              ...planBadgeStyle,
              ...(() => {
                if (uiState === "trial_expired" || uiState === "paid_expired") {
                  return { background: "#fef2f2", color: "#b91c1c" };
                }
                if (uiState === "paid_active_more_than_3_days" || uiState === "paid_active_3_days_or_less") {
                  return { background: "#eef2ff", color: "#3730a3" };
                }
                if (uiState === "trial_active_3_days_or_less") {
                  return { background: "#fffbeb", color: "#b45309" };
                }
                return { background: "#f0f9ff", color: "#0369a1" };
              })(),
            }}
          >
            {cabinetBadgeLabel(uiState)}
          </div>
        </div>

        <div style={infoBlock}>
          <div style={infoRow}>
            <span style={labelStyle}>Email</span>
            <span style={valueStyle}>{user.email}</span>
          </div>
          <div style={infoRow}>
            <span style={labelStyle}>Подтверждение почты</span>
            <span
              style={{
                ...valueStyle,
                color: !needsEmailCodeVerification(user, profile) ? "#166534" : "#b91c1c",
              }}
            >
              {!needsEmailCodeVerification(user, profile)
                ? "Почта подтверждена"
                : "Почта не подтверждена"}
            </span>
          </div>
          <div style={infoRow}>
            <span style={labelStyle}>Имя</span>
            <span style={valueStyle}>{profile?.name || "не указано"}</span>
          </div>
          <div style={infoRow}>
            <span style={labelStyle}>Телефон</span>
            <span style={valueStyle}>{profile?.phone || "не указан"}</span>
          </div>
          <div style={infoRow}>
            <span style={labelStyle}>Статус</span>
            <span style={{ ...valueStyle, color: accessOk ? "#166534" : "#b91c1c" }}>
              {profile ? cabinetAccessStatusLabel(profile) : "—"}
            </span>
          </div>
          <div style={infoRow}>
            <span style={labelStyle}>Срок</span>
            <span style={valueStyle}>
              {profile ? cabinetAccessUntilLabel(profile) : "—"}
            </span>
          </div>

          {uiState === "no_trial_started" && (
            <div style={infoRow}>
              <span style={labelStyle}>Разделы</span>
              <span style={valueStyle}>
                Откроются после первого сохранённого расчёта в калькуляторе
              </span>
            </div>
          )}

          {profile && cabinetShowsTrialEndDateRow(profile) && trialEndLabel ? (
            <div style={infoRow}>
              <span style={labelStyle}>Действует до</span>
              <span style={valueStyle}>{trialEndLabel}</span>
            </div>
          ) : null}

          {profile && cabinetShowsPaidAccessUntilRow(profile) && paidUntilMs > 0 ? (
            <div style={infoRow}>
              <span style={labelStyle}>Доступ до</span>
              <span style={valueStyle}>{new Date(paidUntilMs).toLocaleString("ru-RU")}</span>
            </div>
          ) : null}
        </div>

        <div
          style={{
            ...topButtons,
            gridTemplateColumns: salesActive ? "repeat(auto-fit, minmax(180px, 1fr))" : "1fr",
          }}
        >
          {salesActive ? (
            <button type="button" onClick={() => router.push("/billing")} style={primaryButton}>
              {cabinetBillingPrimaryCtaLabel(uiState)}
            </button>
          ) : null}
          <button type="button" onClick={handleLogout} style={logoutButton}>
            Выйти
          </button>
        </div>
      </div>

      {profile && canShowReferral(profile) ? (
        <div
          style={{
            marginBottom: "16px",
            padding: "16px 18px",
            borderRadius: "16px",
            background: "linear-gradient(135deg,#f0fdf4 0%,#fff 50%)",
            border: "1px solid #86efac",
            boxShadow: "0 8px 22px rgba(22,101,52,0.08)",
          }}
        >
          <div style={{ fontSize: "17px", fontWeight: 800, color: "#14532d", marginBottom: "8px" }}>
            Хочешь зарабатывать на этом сервисе?
          </div>
          <div style={{ fontSize: "15px", color: "#166534", lineHeight: 1.5, marginBottom: "14px" }}>
            Приглашай других мастеров и получай 30% с каждой оплаты.
          </div>
          <button
            type="button"
            onClick={() => router.push("/partner")}
            style={{
              padding: "10px 16px",
              borderRadius: "10px",
              border: "1px solid #15803d",
              background: "#15803d",
              color: "#fff",
              fontWeight: 700,
              cursor: "pointer",
              fontSize: "15px",
            }}
          >
            Получить ссылку
          </button>
        </div>
      ) : null}

      <div style={gridStyle}>
        {visibleFeatureCards.map((item) => {
          const allowed = hasFeatureAccess(profile, item.key);

          return (
            <button
              key={item.key}
              onClick={() => handleOpenFeature(item)}
              style={{
                ...menuCardButton,
                opacity: allowed ? 1 : 0.72,
                border: allowed ? "1px solid #eef1f4" : "1px solid #fecaca",
              }}
            >
              <div style={menuTopLine}>
                <div style={menuTitle}>{item.title}</div>
                <div
                  style={{
                    ...accessMiniBadge,
                    background: allowed ? "#ecfdf5" : "#fff1f2",
                    color: allowed ? "#166534" : "#b91c1c",
                  }}
                >
                  {allowed ? "Доступ" : "Нет доступа"}
                </div>
              </div>
              <div style={menuText}>{item.text}</div>
            </button>
          );
        })}
      </div>

      <div style={gridStyle}>
        <button
          type="button"
          onClick={() => router.push("/about")}
          style={{
            ...menuCardButton,
            border: "1px solid #eef1f4",
          }}
        >
          <div style={menuTopLine}>
            <div style={menuTitle}>О сервисе</div>
          </div>
          <div style={menuText}>Автор сервиса, цели продукта и контакты</div>
        </button>
      </div>
      <div style={dashChannelCard}>
        <div style={dashChannelTitle}>📌 Канал для монтажников</div>
        <p style={dashChannelLead}>Я делюсь:</p>
        <ul style={dashChannelList}>
          <li>лайфхаками по работе</li>
          <li>разбором ремонта и диагностики</li>
          <li>обновлениями сервиса</li>
          <li>отвечаю на вопросы</li>
        </ul>
        <a
          href="https://t.me/hvac_saas"
          target="_blank"
          rel="noopener noreferrer"
          style={dashChannelBtn}
        >
          Открыть канал
        </a>
      </div>

      {!isTelegramMiniApp() ? (
        <TelegramMiniAppLinkBlock
          telegramUserId={profile?.telegramUserId}
          telegramUsername={profile?.telegramUsername}
        />
      ) : null}

    </div></WorkspaceFrame>
  );
}

const dashChannelCard: React.CSSProperties = {
  marginBottom: "14px",
  padding: "14px 16px",
  borderRadius: "16px",
  background: "#f0fdf4",
  border: "1px solid #bbf7d0",
  boxSizing: "border-box",
};
const dashChannelTitle: React.CSSProperties = {
  fontSize: "16px",
  fontWeight: 800,
  color: "#14532d",
  marginBottom: "8px",
};
const dashChannelLead: React.CSSProperties = {
  margin: "0 0 6px",
  fontSize: "14px",
  fontWeight: 600,
  color: "#166534",
};
const dashChannelList: React.CSSProperties = {
  margin: "0 0 12px",
  paddingLeft: "20px",
  fontSize: "14px",
  lineHeight: 1.5,
  color: "#15803d",
};
const activationCalculatorCtaBtn: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "14px 22px",
  borderRadius: "14px",
  border: "none",
  background: "#2563eb",
  color: "#fff",
  fontSize: "16px",
  fontWeight: 800,
  cursor: "pointer",
  boxShadow: "0 4px 14px rgba(37,99,235,0.35)",
};

const dashChannelBtn: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "100%",
  maxWidth: "280px",
  padding: "10px 16px",
  borderRadius: "12px",
  background: "#15803d",
  color: "#fff",
  fontSize: "14px",
  fontWeight: 700,
  textDecoration: "none",
  boxSizing: "border-box",
};

const pageStyle: React.CSSProperties = {
  minHeight: "100vh",
  background: "#f4f6f8",
  padding: "12px clamp(12px, 4vw, 16px)",
  maxWidth: "920px",
  margin: "0 auto",
  boxSizing: "border-box",
};
const loadingStyle: React.CSSProperties = { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "18px" };
const topCard: React.CSSProperties = { background: "#ffffff", borderRadius: "20px", padding: "20px", boxShadow: "0 10px 28px rgba(0,0,0,0.06)", marginBottom: "16px" };
const topHeader: React.CSSProperties = { display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "flex-start", marginBottom: "16px" };
const smallLabel: React.CSSProperties = { fontSize: "12px", color: "#6b7280", marginBottom: "6px" };
const titleStyle: React.CSSProperties = { margin: 0, fontSize: "30px", lineHeight: 1.05 };
const planBadgeStyle: React.CSSProperties = { padding: "8px 12px", borderRadius: "999px", fontSize: "13px", fontWeight: 800, whiteSpace: "nowrap" };
const infoBlock: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px", marginBottom: "16px" };
const infoRow: React.CSSProperties = { display: "flex", flexDirection: "column", gap: "4px", padding: "12px", borderRadius: "14px", background: "#f9fafb", border: "1px solid #eef1f4" };
const labelStyle: React.CSSProperties = { fontSize: "12px", color: "#6b7280" };
const valueStyle: React.CSSProperties = { fontSize: "16px", fontWeight: 700, color: "#111827", wordBreak: "break-word" };
const topButtons: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px" };
const gridStyle: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "12px", marginBottom: "16px" };
const menuCardButton: React.CSSProperties = { textAlign: "left", background: "#ffffff", borderRadius: "18px", padding: "16px", boxShadow: "0 4px 18px rgba(0,0,0,0.05)", cursor: "pointer" };
const menuTopLine: React.CSSProperties = { display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "flex-start", marginBottom: "8px" };
const menuTitle: React.CSSProperties = { fontSize: "18px", fontWeight: 800 };
const menuText: React.CSSProperties = { fontSize: "14px", color: "#6b7280", lineHeight: 1.45 };
const accessMiniBadge: React.CSSProperties = { padding: "6px 8px", borderRadius: "999px", fontSize: "11px", fontWeight: 800, whiteSpace: "nowrap" };
const primaryButton: React.CSSProperties = { width: "100%", padding: "14px 16px", borderRadius: "14px", border: "none", background: "#111827", color: "#fff", fontSize: "15px", fontWeight: 700, cursor: "pointer" };
const logoutButton: React.CSSProperties = { width: "100%", padding: "14px 16px", borderRadius: "14px", border: "1px solid #d1d5db", background: "#fff", color: "#111827", fontSize: "15px", fontWeight: 600, cursor: "pointer" };
