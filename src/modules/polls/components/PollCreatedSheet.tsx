"use client";

import * as React from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { AlertTriangle, Check, Clock, Copy, ExternalLink, Lock, PlusCircle, RotateCcw } from "lucide-react";
import type { PollAdmin, PollStatus } from "@/contracts";

interface StoredAdminInfo {
  code: string;
  adminUrl: string;
  adminKey: string | null;
}

export function PollCreatedSheet({
  code,
  question,
  isCreated,
  initialStatus = "OPEN",
  initialClosesAt = null,
}: {
  code: string;
  question: string;
  isCreated: boolean;
  initialStatus?: PollStatus;
  initialClosesAt?: string | null;
}) {
  const [shareUrl, setShareUrl] = React.useState(`/p/${code}`);
  const [adminInfo, setAdminInfo] = React.useState<StoredAdminInfo | null>(null);
  const [qrDataUrl, setQrDataUrl] = React.useState<string | null>(null);
  const [copiedShare, setCopiedShare] = React.useState(false);
  const [copiedAdmin, setCopiedAdmin] = React.useState(false);
  const [status, setStatus] = React.useState<PollStatus>(initialStatus);
  const [closesAt, setClosesAt] = React.useState<string | null>(initialClosesAt);
  const [confirmingClose, setConfirmingClose] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const url = `${window.location.origin}/p/${code}`;
    setShareUrl(url);

    QRCode.toDataURL(url, { width: 220, margin: 2 })
      .then((dataUrl) => setQrDataUrl(dataUrl))
      .catch(() => setQrDataUrl(null));

    try {
      const raw = window.localStorage.getItem(`pollpulse:created:${code}`);
      if (raw) {
        setAdminInfo(JSON.parse(raw) as StoredAdminInfo);
      } else if (window.location.hash.startsWith("#key=")) {
        const key = window.location.hash.slice(5);
        setAdminInfo({
          code,
          adminUrl: `${window.location.origin}/p/${code}/admin#key=${key}`,
          adminKey: key,
        });
      }
    } catch {
      // Ignore storage errors
    }
  }, [code]);

  async function copyText(text: string, which: "share" | "admin") {
    try {
      await navigator.clipboard.writeText(text);
      if (which === "share") {
        setCopiedShare(true);
        setTimeout(() => setCopiedShare(false), 2000);
      } else {
        setCopiedAdmin(true);
        setTimeout(() => setCopiedAdmin(false), 2000);
      }
    } catch {
      // Fallback ignored
    }
  }

  function adminHeaders(): Record<string, string> {
    return {
      "Content-Type": "application/json",
      ...(adminInfo?.adminKey ? { "X-Admin-Key": adminInfo.adminKey } : {}),
    };
  }

  async function handleCloseNow() {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/polls/${code}/close`, {
        method: "POST",
        headers: adminHeaders(),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to close poll");
        return;
      }
      const json = (await res.json()) as { data: PollAdmin };
      setStatus(json.data.status);
      setClosesAt(json.data.closesAt);
      setConfirmingClose(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleReopen() {
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/polls/${code}/reopen`, {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to reopen poll");
        return;
      }
      const json = (await res.json()) as { data: PollAdmin };
      setStatus(json.data.status);
      setClosesAt(json.data.closesAt);
    } finally {
      setBusy(false);
    }
  }

  async function handleExtend(minutes: number) {
    setBusy(true);
    setActionError(null);
    try {
      const baseMs = closesAt ? Math.max(Date.now(), new Date(closesAt).getTime()) : Date.now();
      const nextClosesAt = new Date(baseMs + minutes * 60_000).toISOString();
      const res = await fetch(`/api/v1/polls/${code}`, {
        method: "PATCH",
        headers: adminHeaders(),
        body: JSON.stringify({ closesAt: nextClosesAt }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setActionError(err?.detail ?? "Failed to extend poll");
        return;
      }
      const json = (await res.json()) as { data: PollAdmin };
      setStatus(json.data.status);
      setClosesAt(json.data.closesAt);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {isCreated && (
        <div
          role="status"
          className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-950"
        >
          Poll created! Share the link or QR code below to start collecting votes.
        </div>
      )}

      <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Poll Admin & Share
            </span>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
              {question}
            </h1>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              status === "CLOSED"
                ? "bg-slate-200 text-slate-800"
                : "bg-emerald-100 text-emerald-900"
            }`}
          >
            {status}
          </span>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <span className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            Lifecycle Controls
          </span>

          <div className="flex flex-wrap gap-2">
            {status !== "CLOSED" ? (
              <>
                {confirmingClose ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCloseNow()}
                      className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 cursor-pointer"
                    >
                      Confirm Close
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmingClose(false)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmingClose(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-50 cursor-pointer"
                  >
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Close now</span>
                  </button>
                )}

                {[5, 15, 60].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleExtend(mins)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                  >
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>+{mins} min</span>
                  </button>
                ))}
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleReopen()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reopen poll</span>
              </button>
            )}
          </div>

          {actionError && (
            <p role="alert" className="text-xs font-medium text-red-700">
              {actionError}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <label htmlFor="share-link-input" className="block text-sm font-semibold text-slate-900">
            Voter share link
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="share-link-input"
              type="text"
              readOnly
              value={shareUrl}
              className="h-10 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm text-slate-800"
            />
            <button
              type="button"
              onClick={() => void copyText(shareUrl, "share")}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800 cursor-pointer"
            >
              {copiedShare ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Copy link</span>
                </>
              )}
            </button>
          </div>
        </div>

        {qrDataUrl && (
          <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrDataUrl}
              alt={`QR code for poll ${code}`}
              width={200}
              height={200}
              className="rounded-lg bg-white p-2 shadow-xs"
            />
            <p className="mt-2 text-xs font-medium text-slate-600">
              Code: <span className="font-mono font-bold text-slate-900">{code}</span>
            </p>
          </div>
        )}

        {adminInfo?.adminKey && (
          <div
            role="alert"
            className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
              <div className="space-y-1 text-sm">
                <p className="font-bold">Save your secret admin link</p>
                <p className="text-amber-900">
                  You created this poll anonymously. This admin key is shown only once—save it to
                  edit, close, or export your poll later.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                readOnly
                aria-label="Secret admin link"
                value={adminInfo.adminUrl}
                className="h-10 flex-1 rounded-lg border border-amber-300 bg-white px-3 font-mono text-xs text-slate-900"
              />
              <button
                type="button"
                onClick={() => void copyText(adminInfo.adminUrl, "admin")}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-amber-900 px-4 text-sm font-semibold text-white hover:bg-amber-950 cursor-pointer"
              >
                {copiedAdmin ? (
                  <>
                    <Check className="h-4 w-4" aria-hidden="true" />
                    <span>Copied admin link</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span>Copy admin link</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <Link
            href={`/p/${code}`}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700 hover:underline"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span>Open voting page</span>
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Create another poll</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
