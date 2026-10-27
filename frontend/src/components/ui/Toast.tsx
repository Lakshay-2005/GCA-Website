"use client";

import { useCallback, type ReactNode } from "react";
import { Toaster, toast } from "sonner";
import { CheckCircle2, Info, OctagonAlert } from "lucide-react";
import { useTheme } from "@/lib/theme";

type ToastVariant = "success" | "error" | "info";

interface ToastOptions {
  /** e.g. { label: "Undo", onClick } — the toast stays a little longer so it can be used. */
  action?: { label: string; onClick: () => void };
  duration?: number;
}

const ICONS = {
  success: <CheckCircle2 className="h-5 w-5 text-success" strokeWidth={2.25} aria-hidden="true" />,
  error: <OctagonAlert className="h-5 w-5 text-emergency" strokeWidth={2.25} aria-hidden="true" />,
  info: <Info className="h-5 w-5 text-primary" strokeWidth={2.25} aria-hidden="true" />,
};

/** Toaster mounted once; sits above the phone tab bar and follows the app theme. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { resolved } = useTheme();
  return (
    <>
      {children}
      <Toaster
        theme={resolved}
        position="bottom-center"
        offset={24}
        mobileOffset={{ bottom: 112 }}
        gap={10}
        icons={{ success: ICONS.success, error: ICONS.error, info: ICONS.info }}
        toastOptions={{
          classNames: {
            toast: "!rounded-2xl !border !border-neutral-200 !bg-surface !text-neutral-900 !shadow-modal !px-4 !py-3.5 !gap-3 font-medium",
            title: "!text-[15px] !leading-snug",
            actionButton: "!rounded-lg !bg-primary !px-3 !py-1.5 !text-[14px] !font-semibold !text-white",
          },
        }}
      />
    </>
  );
}

export function useToast() {
  const showToast = useCallback((text: string, variant: ToastVariant = "info", options: ToastOptions = {}) => {
    const fn = variant === "success" ? toast.success : variant === "error" ? toast.error : toast.info;
    fn(text, {
      duration: options.duration ?? (options.action ? 6000 : 4000),
      action: options.action ? { label: options.action.label, onClick: options.action.onClick } : undefined,
    });
  }, []);
  return { showToast };
}
