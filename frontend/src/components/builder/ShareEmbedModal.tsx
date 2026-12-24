'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, QrCode, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';

interface ShareEmbedModalProps {
  open: boolean;
  slug: string;
  formName: string;
  onClose: () => void;
}

export default function ShareEmbedModal({
  open,
  slug,
  formName,
  onClose,
}: ShareEmbedModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [origin, setOrigin] = useState('http://localhost:3000');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin);
    }
  }, []);

  const publicUrl = `${origin}/f/${slug}`;
  const iframeSnippet = `<iframe src="${publicUrl}" width="100%" height="680" frameborder="0" style="border:1px solid #e4e4e7;border-radius:8px;"></iframe>`;
  const scriptSnippet = `<div data-aiforms-slug="${slug}"></div>\n<script src="${origin}/embed.js" data-form="${publicUrl}" async></script>`;

  useEffect(() => {
    if (!open || !slug) return;
    QRCode.toDataURL(publicUrl, { width: 220, margin: 2 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [open, slug, publicUrl]);

  if (!open) return null;

  function copyText(text: string, label: string) {
    navigator.clipboard?.writeText(text);
    toast.success(`${label} copied.`);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-lg border bg-background p-5 shadow-lg space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b pb-3">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <QrCode className="h-4 w-4" />
              <span>Share &amp; Embed: {formName}</span>
            </h3>
            <p className="text-xs text-muted-foreground">Public link, QR code, and website embed snippets</p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Public Form URL</Label>
          <div className="flex items-center gap-2">
            <input
              readOnly
              value={publicUrl}
              className="flex h-9 flex-1 rounded-md border bg-muted/40 px-3 text-xs font-mono"
            />
            <Button type="button" size="sm" variant="outline" onClick={() => copyText(publicUrl, 'Public URL')}>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </Button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-4 rounded-md border bg-muted/20 p-3">
          {qrDataUrl ? (
            <img src={qrDataUrl} alt="Form QR code" className="h-32 w-32 rounded border bg-white p-1" />
          ) : (
            <div className="h-32 w-32 rounded border bg-muted animate-pulse" />
          )}
          <div className="space-y-2 text-xs">
            <p className="font-medium">QR Code</p>
            <p className="text-muted-foreground">
              Print on flyers, event badges, or slides so respondents scan directly to this form.
            </p>
            {qrDataUrl && (
              <Button asChild type="button" size="sm" variant="outline">
                <a href={qrDataUrl} download={`${slug}-qr.png`}>
                  <Download className="h-3.5 w-3.5" />
                  <span>Download PNG</span>
                </a>
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Iframe Embed Snippet</Label>
            <button
              type="button"
              onClick={() => copyText(iframeSnippet, 'Iframe snippet')}
              className="text-[11px] font-medium underline underline-offset-4 cursor-pointer"
            >
              Copy HTML
            </button>
          </div>
          <pre className="overflow-x-auto rounded-md border bg-zinc-950 p-2.5 text-[11px] text-zinc-200">
            {iframeSnippet}
          </pre>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Script Embed Snippet</Label>
            <button
              type="button"
              onClick={() => copyText(scriptSnippet, 'Script snippet')}
              className="text-[11px] font-medium underline underline-offset-4 cursor-pointer"
            >
              Copy Script
            </button>
          </div>
          <pre className="overflow-x-auto rounded-md border bg-zinc-950 p-2.5 text-[11px] text-zinc-200">
            {scriptSnippet}
          </pre>
        </div>
      </div>
    </div>
  );
}
