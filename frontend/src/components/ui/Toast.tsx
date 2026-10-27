"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { CheckCircle2, Info, OctagonAlert } from "lucide-react";
import { cn } from "@/lib/utils";

interface ToastMessage {
  id: number;
  text: string;
  variant: "success" | "error" | "info";
}

interface ToastContextValue {
  showToast: (text: string, variant?: ToastMessage["variant"]) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const VARIANT_CONFIG: Record<ToastMessage["variant"], { className: string; icon: typeof CheckCircle2 }> = {
  success: { className: "bg-neutral-900 text-white", icon: CheckCircle2 },
  error: { className: "bg-emergency text-white", icon: OctagonAlert },
  info: { className: "bg-neutral-900 text-white", icon: Info },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = useCallback((text: string, variant: ToastMessage["variant"] = "info") => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, variant }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6" aria-live="polite">
        {toasts.map((toast) => {
          const { className, icon: Icon } = VARIANT_CONFIG[toast.variant];
          return (
            <div
              key={toast.id}
              className={cn(
                "flex items-center gap-2.5 rounded-pill px-4 py-2.5 text-secondary font-medium shadow-modal duration-200 animate-in fade-in slide-in-from-bottom-2",
                className,
              )}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
              {toast.text}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within a ToastProvider");
  return ctx;
}
