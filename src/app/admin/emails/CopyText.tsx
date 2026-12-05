"use client";
import { useState } from "react";

/** A small "Copy" button for a block of text (e.g. a WhatsApp caption). */
export function CopyText({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="fc-btn fc-btn-outline !min-w-0 !px-4 !py-2 text-sm text-ink"
      onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? "Copied" : "Copy caption"}
    </button>
  );
}
