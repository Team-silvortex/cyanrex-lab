import { FormEvent, useState } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import Link from "next/link";

import { AuthBrand } from "../src/components/AuthHeader";
import PersonalEntries from "../src/components/PersonalDraftLink";
import { getEngineUrl } from "../src/config/runtime";
import { useI18n } from "../src/i18n/context";
import { localizeLegacyText } from "../src/i18n/legacyText";
import { parseSafeRedirectPath, sanitizeForDisplay } from "../src/utils/security";

type LoginResponse = {
  ok: boolean;
  message: string;
};

export default function LoginPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const engineUrl = getEngineUrl();
  const title = t("auth.login");

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`${engineUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ username, password, otp }),
      });

      const json = (await response.json()) as LoginResponse;
      if (!response.ok || !json.ok) {
        throw new Error(json.message || `HTTP ${response.status}`);
      }

      const next = parseSafeRedirectPath(
        typeof router.query.next === "string" ? router.query.next : undefined,
      );
      router.replace(next);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      <Head><title>{`${title} · CYANREX`}</title></Head>
      <main className="auth-card sign-in">
        <div className="personal-start">
          <AuthBrand />
          <PersonalEntries login />
        </div>
        <section className="workspace-sign-in" aria-labelledby="sign-in-title">
          <h1 id="sign-in-title">{title}</h1>
          <p className="meta">{t("auth.passwordOtpVerification")}</p>

          <form onSubmit={onSubmit} style={{ marginTop: 14 }}>
            <div className="grid">
              <label className="field-label">{t("auth.username")}
                <input
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </label>
              <label className="field-label">{t("auth.password")}
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </label>
              <label className="field-label">{t("auth.otp6")}
                <input
                  type="text"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  required
                />
              </label>
              <button type="submit" disabled={loading}>
                {loading ? t("auth.signingIn") : t("auth.signIn")}
              </button>
            </div>
          </form>

          {error && <p role="alert" className="error" style={{ marginTop: 12 }}>{sanitizeForDisplay(localizeLegacyText(error, t))}</p>}

          <Link href="/otp-setup" className="auth-otp-cta">{t("auth.noOtpBound")}</Link>
          <div className="auth-links">
            <Link href="/join">{t("classroom.join")}</Link>
            <Link href="/register">{t("auth.noAccount")}</Link>
          </div>
          <details className="auth-help">
            <summary>{t("auth.loginHelp")}</summary>
            <p>{t("auth.loginHintDefault")}</p>
          </details>
        </section>
      </main>
    </div>
  );
}
