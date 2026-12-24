import Link from "next/link";
import { FormEvent, useState } from "react";

import AuthHeader from "../src/components/AuthHeader";
import { getEngineUrl } from "../src/config/runtime";
import { useI18n } from "../src/i18n/context";
import { sanitizeForDisplay } from "../src/utils/security";

type RegisterResponse = {
  ok: boolean;
  message: string;
  issuer?: string;
  account_name?: string;
  secret?: string;
  otpauth_uri?: string;
};

export default function RegisterPage() {
  const { t } = useI18n();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<RegisterResponse | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const engineUrl = getEngineUrl();

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setPayload(null);
    setQrDataUrl(null);

    if (password !== confirmPassword) {
      setError(t("auth.passwordMismatch"));
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`${engineUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const json = (await response.json()) as RegisterResponse;
      if (!response.ok || !json.ok || !json.otpauth_uri) {
        throw new Error(json.message || `HTTP ${response.status}`);
      }

      setPayload(json);
      const qrcode = await import("qrcode");
      const dataUrl = await qrcode.toDataURL(json.otpauth_uri, {
        width: 280,
        margin: 1,
      });
      setQrDataUrl(dataUrl);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      <section className="auth-card">
        <AuthHeader title={t("auth.register")} />
        <p className="meta">{t("auth.passwordOtpVerification")}</p>

        <form onSubmit={onSubmit} style={{ marginTop: 14 }}>
          <div className="grid">
            <label className="field-label">{t("auth.username")}
              <input
                type="text"
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder={t("auth.usernamePlaceholderCreate")}
                required
              />
            </label>
            <label className="field-label">{t("auth.password")}
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={t("auth.passwordPlaceholderCreate")}
                required
              />
            </label>
            <label className="field-label">{t("auth.confirmPassword")}
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            </label>
            <button type="submit" disabled={loading}>
              {loading ? t("auth.creating") : t("auth.createAccount")}
            </button>
          </div>
        </form>

        {error && <p role="alert" className="error" style={{ marginTop: 12 }}>{sanitizeForDisplay(localizeLegacyText(error, t))}</p>}

        {payload && (
          <div className="panel" style={{ marginTop: 14, background: "var(--panel-2)" }}>
            <p className="meta" style={{ marginTop: 0 }}>
              {t("auth.accountCreated", { account: payload.account_name ?? "" })}
            </p>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt={t("auth.totpQrCode")}
                width={240} height={240} style={{ borderRadius: 10, border: "1px solid var(--line)" }}
              />
            )}
            <p className="meta" style={{ marginTop: 10 }}>
              {t("auth.secretLabel")}: <code>{payload.secret}</code>
            </p>
          </div>
        )}

        <p style={{ marginTop: 12 }}>
          <Link href="/login" className="meta">{t("auth.hasAccount")}</Link>
        </p>
      </section>
    </div>
  );
}
import { localizeLegacyText } from "../src/i18n/legacyText";
