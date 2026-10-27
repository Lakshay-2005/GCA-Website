"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Modal } from "./Modal";
import { Button } from "./Button";

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  /** Plain-language explanation of consequences — required so destructive actions are never ambiguous. */
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "destructive" | "primary";
  /** Extra guard for irreversible actions: the user must type this exact word to enable confirm. */
  requireTypedConfirmation?: string;
}

/**
 * Shared confirmation dialog for destructive/irreversible actions (delete user,
 * delete medication, remove access, etc.) — docs/17 requires explicit
 * confirmation and consequence disclosure before any destructive action.
 */
export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "destructive",
  requireTypedConfirmation,
}: ConfirmDialogProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typedValue, setTypedValue] = useState("");

  const isTypedGuardSatisfied = !requireTypedConfirmation || typedValue.trim() === requireTypedConfirmation;

  async function handleConfirm() {
    setError(null);
    setIsSubmitting(true);
    try {
      await onConfirm();
      setTypedValue("");
      onClose();
    } catch {
      setError("This action could not be completed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === "destructive" ? "destructive" : "primary"}
            onClick={handleConfirm}
            isLoading={isSubmitting}
            disabled={!isTypedGuardSatisfied}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex gap-3 rounded-md bg-warning-light p-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" strokeWidth={2} aria-hidden="true" />
          <div className="text-secondary text-neutral-700">{description}</div>
        </div>
        {requireTypedConfirmation && (
          <div className="flex flex-col gap-1.5">
            <label className="text-secondary font-medium text-neutral-700" htmlFor="confirm-typed-input">
              Type <span className="font-mono font-semibold">{requireTypedConfirmation}</span> to confirm
            </label>
            <input
              id="confirm-typed-input"
              value={typedValue}
              onChange={(e) => setTypedValue(e.target.value)}
              className="min-h-touch rounded-md border border-neutral-200 bg-surface px-3 text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
              autoComplete="off"
            />
          </div>
        )}
        {error && <p className="text-secondary text-emergency">{error}</p>}
      </div>
    </Modal>
  );
}
