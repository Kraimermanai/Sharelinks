"use client";

import { useState } from "react";
import {
  displayHost,
  faviconDomain,
  faviconFallbackLetter,
  faviconSrc,
  safeExternalUrl,
} from "@/lib/safe-url";

export function Favicon({ url }: { url: string }) {
  const src = faviconSrc(url);
  const domain = faviconDomain(url);
  const href = safeExternalUrl(url);
  const host = href ? displayHost(href) : domain;
  const [failed, setFailed] = useState(!src);

  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-sm sl-muted">
      {failed || !src ? (
        <span
          aria-hidden="true"
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--bg-muted)] text-xs font-semibold text-[var(--fg)]"
        >
          {faviconFallbackLetter(url)}
        </span>
      ) : (
        <img
          src={src}
          alt=""
          width={24}
          height={24}
          className="h-6 w-6 shrink-0 rounded-md bg-[var(--bg-muted)] object-contain"
          onError={() => setFailed(true)}
        />
      )}
      <span className="truncate">{host ?? url}</span>
    </span>
  );
}
