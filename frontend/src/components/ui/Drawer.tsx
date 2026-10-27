"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { IconButton } from "./IconButton";

interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

export function Drawer({ isOpen, onClose, title, children }: DrawerProps) {
  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-50 bg-neutral-900/40 duration-150 animate-in fade-in" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white p-4 shadow-modal duration-200 animate-in slide-in-from-left"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-card-heading text-neutral-900">{title}</h2>
          <IconButton label="Close menu" onClick={onClose} icon={<X className="h-4.5 w-4.5" strokeWidth={2} />} />
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
