/**
 * Открытие диалога Telegram с клиентом по username (не t.me/share/url).
 */

export type TelegramWebAppOpener = {
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
};

export type CopyQuoteTelegramResult =
  | { kind: "opened_username"; username: string; copied: boolean }
  | { kind: "phone_only"; copied: boolean }
  | { kind: "missing_contact" }
  | { kind: "invalid_contact" };

const USERNAME_RE = /^[a-zA-Z0-9_]{5,32}$/;
const TME_USER_RE =
  /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{5,32})\/?(?:\?.*)?$/i;

export function normalizeTelegramUsername(input: string): string | null {
  const raw = String(input || "").trim();
  if (!raw) return null;

  const urlMatch = raw.match(TME_USER_RE);
  if (urlMatch?.[1]) {
    const u = urlMatch[1];
    return USERNAME_RE.test(u) ? u : null;
  }

  const withoutAt = raw.replace(/^@/, "").trim();
  if (!USERNAME_RE.test(withoutAt)) return null;

  const digits = withoutAt.replace(/\D/g, "");
  if (digits.length >= 10 && !/[a-zA-Z_]/.test(withoutAt)) return null;

  return withoutAt;
}

export function isTelegramPhoneContact(input: string): boolean {
  const raw = String(input || "").trim();
  if (!raw || normalizeTelegramUsername(raw)) return false;
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 10;
}

export function buildTelegramDirectChatUrl(
  username: string,
  options?: { mobileAppScheme?: boolean }
): string {
  const safe = String(username || "")
    .replace(/^@/, "")
    .replace(/[^a-zA-Z0-9_]/g, "");
  if (options?.mobileAppScheme) {
    return `tg://resolve?domain=${safe}`;
  }
  return `https://t.me/${safe}`;
}

export function isMobileUserAgent(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(navigator.userAgent);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  const value = String(text || "");
  if (!value) return false;
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* fallback */
  }
  if (typeof document === "undefined") return false;
  try {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function openUrl(
  url: string,
  options?: { telegramWebApp?: TelegramWebAppOpener | null; preferNewTab?: boolean }
): void {
  if (typeof window === "undefined") return;
  const wa = options?.telegramWebApp;
  const isTelegramHost =
    /^https?:\/\/(t\.me|telegram\.me)\//i.test(url) || url.startsWith("tg://");

  if (isTelegramHost && wa?.openTelegramLink) {
    try {
      wa.openTelegramLink(url);
      return;
    } catch {
      /* */
    }
  }

  if (wa?.openLink) {
    try {
      wa.openLink(url);
      return;
    } catch {
      /* */
    }
  }

  if (options?.preferNewTab === false) {
    window.location.href = url;
    return;
  }

  window.open(url, "_blank", "noopener,noreferrer");
}

export const TELEGRAM_USERNAME_OPEN_HINT =
  "Текст скопирован. Вставьте его в открывшийся чат Telegram.";

export const TELEGRAM_PHONE_ONLY_HINT =
  "Telegram не умеет надёжно открывать чат по номеру телефона. Текст скопирован — откройте клиента в Telegram и вставьте сообщение.";

export type CopyQuoteThenOpenParams = {
  clientContact: string;
  quoteText: string;
  telegramWebApp?: TelegramWebAppOpener | null;
  isMobile?: boolean;
};

/**
 * Username → copy + direct t.me/{user}. Phone → copy only + hint. Без t.me/share/url.
 */
export async function copyQuoteThenOpenTelegramClient(
  params: CopyQuoteThenOpenParams
): Promise<CopyQuoteTelegramResult & { userMessage: string }> {
  const contact = String(params.clientContact || "").trim();
  const quoteText = String(params.quoteText || "").trim();

  if (!contact) {
    return { kind: "missing_contact", userMessage: "Укажите Telegram username или телефон клиента." };
  }

  const username = normalizeTelegramUsername(contact);
  if (username) {
    const copied = quoteText ? await copyTextToClipboard(quoteText) : false;
    const mobile = params.isMobile ?? isMobileUserAgent();
    const webUrl = buildTelegramDirectChatUrl(username);
    const appUrl = buildTelegramDirectChatUrl(username, { mobileAppScheme: true });

    if (params.telegramWebApp?.openTelegramLink) {
      openUrl(webUrl, { telegramWebApp: params.telegramWebApp });
    } else if (mobile) {
      window.location.href = appUrl;
      window.setTimeout(() => {
        try {
          openUrl(webUrl, { preferNewTab: true });
        } catch {
          /* */
        }
      }, 600);
    } else {
      openUrl(webUrl, { preferNewTab: true });
    }

    return {
      kind: "opened_username",
      username,
      copied,
      userMessage: copied ? TELEGRAM_USERNAME_OPEN_HINT : TELEGRAM_USERNAME_OPEN_HINT,
    };
  }

  if (isTelegramPhoneContact(contact)) {
    const copied = quoteText ? await copyTextToClipboard(quoteText) : false;
    return {
      kind: "phone_only",
      copied,
      userMessage: TELEGRAM_PHONE_ONLY_HINT,
    };
  }

  return {
    kind: "invalid_contact",
    userMessage:
      "Укажите Telegram username (@name, name или t.me/name) или номер телефона с кодом страны.",
  };
}
