"use client";

import { X } from "lucide-react";

export function ErrorBanner({
  message,
  onDismiss,
  title,
}: {
  message: string;
  onDismiss?: () => void;
  title?: string;
}) {
  return (
    <div className="error-banner" role="alert">
      <div>
        {title ? <strong>{title}: </strong> : null}
        <span>{message}</span>
      </div>
      {onDismiss ? (
        <button
          aria-label="Dismiss error"
          className="error-banner-dismiss"
          onClick={onDismiss}
          type="button"
        >
          <X aria-hidden="true" size={16} />
        </button>
      ) : null}
    </div>
  );
}

export function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }
  return (
    <p className="field-error" role="alert">
      {message}
    </p>
  );
}
