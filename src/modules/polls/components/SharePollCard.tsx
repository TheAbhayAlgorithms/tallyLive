"use client";

import * as React from "react";
import QRCode from "qrcode";
import { Check, Copy, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function SharePollCard({
  slug,
  qrEnabled,
}: {
  slug: string;
  qrEnabled: boolean;
}) {
  const [copied, setCopied] = React.useState(false);
  const [showQr, setShowQr] = React.useState(false);
  const [qrDataUrl, setQrDataUrl] = React.useState<string | null>(null);
  const [shareUrl, setShareUrl] = React.useState(`/p/${slug}`);

  React.useEffect(() => {
    setShareUrl(`${window.location.origin}/p/${slug}`);
  }, [slug]);

  React.useEffect(() => {
    if (!qrEnabled || !showQr) return;
    let active = true;
    QRCode.toDataURL(shareUrl, { width: 220, margin: 2 })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [qrEnabled, showQr, shareUrl]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Share this poll</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            readOnly
            value={shareUrl}
            aria-label="Poll share link"
            className="h-10 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
          />
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={handleCopy}>
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Copy link</span>
                </>
              )}
            </Button>

            {qrEnabled && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setShowQr((prev) => !prev)}
                aria-expanded={showQr}
              >
                <QrCode className="h-4 w-4" aria-hidden="true" />
                <span>{showQr ? "Hide QR" : "QR Code"}</span>
              </Button>
            )}
          </div>
        </div>

        {qrEnabled && showQr && qrDataUrl && (
          <div className="flex flex-col items-center rounded-lg border border-slate-200 bg-slate-50 p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrDataUrl}
              alt={`QR code for poll ${slug}`}
              width={200}
              height={200}
              className="rounded-md bg-white p-2 shadow-xs"
            />
            <p className="mt-2 text-xs text-slate-600">Scan to vote from any phone</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
