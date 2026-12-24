import { FormEvent, useRef, useState } from "react";
import { useRouter } from "next/router";

import WorkspaceIcon from "../src/components/WorkspaceIcon";
import SidebarLayout from "../src/components/SidebarLayout";
import { useConfirmedAction } from "../src/components/useConfirmedAction";
import { getEngineUrl } from "../src/config/runtime";
import { useI18n } from "../src/i18n/context";
import { localizeLegacyText } from "../src/i18n/legacyText";
import { sanitizeForDisplay } from "../src/utils/security";

export default function AccountPage() {
  const { t } = useI18n();
  const safety = useConfirmedAction();
  const requestInFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const engineUrl = getEngineUrl();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [otpForPassword, setOtpForPassword] = useState("");
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [deletionOpen, setDeletionOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteOtp, setDeleteOtp] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function toggleDeletion() {
    if (busy || safety.busy) return;
    if (deletionOpen) {
      setDeletePassword("");
      setDeleteOtp("");
      setDeleteConfirm("");
      setDeleteError(null);
    }
    setDeletionOpen(!deletionOpen);
  }

  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (requestInFlight.current || safety.isBusy()) return;
    requestInFlight.current = true;
    setBusy(true);
    setPasswordError(null);
    setPasswordMessage(null);

    try {
      const response = await fetch(`${engineUrl}/auth/password/change`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          otp: otpForPassword,
        }),
      });

      const json = (await response.json()) as { ok?: boolean; message?: string };
      if (!response.ok || !json.ok) {
        throw new Error(json.message || `HTTP ${response.status}`);
      }

      setPasswordMessage(t("account.passwordUpdated"));
      setCurrentPassword("");
      setNewPassword("");
      setOtpForPassword("");
    } catch (err) {
      setPasswordError((err as Error).message);
    } finally {
      requestInFlight.current = false;
      setBusy(false);
    }
  };

  const deleteAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (requestInFlight.current || safety.isBusy()) return;
    setDeleteError(null);

    if (deleteConfirm !== "DELETE") {
      setDeleteError(t("account.deleteConfirmMismatch"));
      return;
    }
    safety.request({ action: t("account.deleteAction"), description: t("safety.deleteAccount") },
      () => performDelete(deletePassword, deleteOtp));
  };

  const performDelete = async (password: string, otp: string) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setBusy(true);
    try {
      const response = await fetch(`${engineUrl}/auth/delete`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password,
          otp,
        }),
      });

      const json = (await response.json()) as { ok?: boolean; message?: string };
      if (!response.ok || !json.ok) {
        throw new Error(json.message || `HTTP ${response.status}`);
      }

      router.replace("/register");
    } catch (err) {
      setDeleteError((err as Error).message);
      throw new Error(localizeLegacyText((err as Error).message, t));
    } finally {
      requestInFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <SidebarLayout title={t("account.title")}>
      {safety.dialog}
      <div className="account-workspace">
        <header className="page-header">
          <div>
            <h2>{t("account.title")}</h2>
            <p className="meta">{t("account.subtitle")}</p>
          </div>
        </header>
        <section className="panel">
          <h3>{t("account.changePassword")}</h3>
          <form className="grid" onSubmit={changePassword}>
            <label className="field-label">{t("account.currentPasswordPlaceholder")}
              <input type="password" autoComplete="current-password" value={currentPassword}
                onChange={event => setCurrentPassword(event.target.value)} required />
            </label>
            <label className="field-label">{t("account.newPasswordPlaceholder")}
              <input type="password" autoComplete="new-password" value={newPassword}
                onChange={event => setNewPassword(event.target.value)} required />
            </label>
            <label className="field-label">{t("auth.otp6")}
              <input type="text" inputMode="numeric" autoComplete="one-time-code" value={otpForPassword}
                onChange={event => setOtpForPassword(event.target.value.replace(/\D/g, "").slice(0, 6))} required />
            </label>
            <button type="submit" disabled={busy || safety.busy}>{t("account.updatePassword")}</button>
          </form>
          {passwordMessage && <p role="status" className="meta">{passwordMessage}</p>}
          {passwordError && <p role="alert" className="error">{sanitizeForDisplay(localizeLegacyText(passwordError, t))}</p>}
        </section>

        <section className="panel account-removal">
          <h3>
            <button type="button" data-testid="delete-account-toggle" aria-expanded={deletionOpen}
              aria-controls="delete-account" disabled={busy || safety.busy} onClick={toggleDeletion}>
              {t("account.deleteAccount")}<WorkspaceIcon name="next" size={17} />
            </button>
          </h3>
          <div id="delete-account" hidden={!deletionOpen}>
            {deletionOpen && <>
              <p className="meta">{t("account.dangerous")}</p>
              <form className="grid" onSubmit={deleteAccount}>
                <label className="field-label">{t("account.accountPasswordPlaceholder")}
                  <input type="password" autoComplete="current-password" value={deletePassword}
                    onChange={event => setDeletePassword(event.target.value)} required />
                </label>
                <label className="field-label">{t("auth.otp6")}
                  <input type="text" inputMode="numeric" autoComplete="one-time-code" value={deleteOtp}
                    onChange={event => setDeleteOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} required />
                </label>
                <label className="field-label">{t("account.confirmDeleteHint")}
                  <input type="text" autoComplete="off" value={deleteConfirm}
                    onChange={event => setDeleteConfirm(event.target.value)} required />
                </label>
                <button type="submit" disabled={busy || safety.busy || deleteConfirm !== "DELETE"} className="button-danger">
                  {t("account.deleteAction")}
                </button>
              </form>
              {deleteError && <p role="alert" className="error">{sanitizeForDisplay(localizeLegacyText(deleteError, t))}</p>}
            </>}
          </div>
        </section>
      </div>
    </SidebarLayout>
  );
}
