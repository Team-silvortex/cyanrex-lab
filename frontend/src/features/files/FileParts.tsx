import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import type { FileMessages } from "../../i18n/locales/localFiles";
import { useDialogFeedback } from "../personal/formFeedback";
import { COVER_HEIGHT, COVER_WIDTH, type Item } from "./snapshot";
import { decodeCover } from "./preview";

export function bytes(amount: number) {
  const power = Math.min(4, Math.floor(Math.log2(Math.max(1, amount)) / 10));
  return Number((amount / 1024 ** power).toFixed(2)) + " " + ["B", "KiB", "MiB", "GiB", "TiB"][power];
}

export function Status({ item, m }: { item: Item; m: FileMessages }) {
  const state = item.file ? (item.chunksSha256 ? "verified" : "local") : item.chunksSha256 ? "missing" : "unverified";
  return <span className={"file-status " + state} data-state={state}>{m[state]}</span>;
}

export function FileCover({ value, label }: { value: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (context) context.putImageData(new ImageData(decodeCover(value), COVER_WIDTH, COVER_HEIGHT), 0, 0);
  }, [value]);
  return <canvas ref={ref} width={COVER_WIDTH} height={COVER_HEIGHT}
    role="img" aria-label={label} data-testid="files-cover" />;
}

export function Popup({ heading, children, onCancel, cancelText, positive, controls, problem, problemCode, busy, reading }: {
  heading: string;
  children: ReactNode;
  onCancel: () => void;
  cancelText: string;
  positive?: { label: string; onClick: () => void; danger?: boolean; disabled?: boolean };
  controls?: ReactNode;
  problem?: string;
  problemCode?: string;
  busy?: boolean;
  reading?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const { attempt, submitted, feedback, headingProps, actionId } = useDialogFeedback(problem, busy);
  // Close while still connected so native focus restoration can find the opener.
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    back.current?.focus({ preventScroll: true });
    el.scrollTop = 0;
    return () => el.close();
  }, []);
  return <dialog ref={dialog} aria-labelledby="popup-heading" aria-busy={busy || undefined} onCancel={event => {
    event.preventDefault();
    if (!busy) onCancel();
  }}>
    <h2 {...headingProps} id="popup-heading">{heading}</h2>
    <div className={problemCode ? "popup-content storage-feedback" : "popup-content"}
      tabIndex={reading ? 0 : undefined} role={reading ? "region" : undefined}
      aria-labelledby={reading ? "popup-heading" : undefined}>
      {children}
      {problem && <p key={attempt} ref={feedback} tabIndex={-1} role="alert"
        data-testid={problemCode ? "files-local-error" : undefined} data-code={problemCode}>{problem}</p>}
    </div>
    <footer>
      <button ref={back} data-testid="files-cancel" disabled={busy} onClick={onCancel}>{cancelText}</button>
      {controls}
      {positive && <button id={actionId} className={positive.danger ? "danger" : "primary"} data-testid="files-confirm"
        disabled={busy || positive.disabled} onClick={() => { submitted(); positive.onClick(); }}>{positive.label}</button>}
    </footer>
  </dialog>;
}
