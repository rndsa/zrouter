"use client";

import Modal from "./Modal";
import Button from "./Button";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";

// Shared secret reveal (Fase 11): EVERY moment that shows or issues an
// API key secret goes through this one popup — create key (Endpoint),
// buyer key (Market), re-viewing a key. The modal cannot be dismissed
// by accident: overlay clicks, Escape and the close dots do nothing;
// only the "Selesai" button closes it.
export default function SecretKeyModal({
  isOpen,
  onClose,
  secret,
  title = "Key Created",
  label,
  note = "Copy & save this key.",
  children,
}) {
  const { copied, copy } = useCopyToClipboard();

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="md"
      closeOnOverlay={false}
      dismissible={false}
    >
      <div className="flex flex-col gap-4">
        {label && <p className="text-sm text-text-muted">{label}</p>}
        <div className="rounded-[10px] bg-surface-2 border border-border-subtle px-4 py-3">
          <code className="font-mono text-base break-all select-all text-text-main">
            {secret}
          </code>
        </div>
        <p className="text-xs text-text-muted flex items-center gap-1.5">
          <span className="material-symbols-outlined text-[16px]">warning</span>
          {note}
        </p>
        {children}
        <div className="flex gap-2">
          <Button
            variant="secondary"
            icon={copied ? "check" : "content_copy"}
            onClick={() => copy(secret || "")}
            fullWidth
          >
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button onClick={onClose} fullWidth>
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
}
