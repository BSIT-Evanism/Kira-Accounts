import { AlertTriangle } from "lucide-react";

export function ServiceUnavailable({
  message = "Kira accounts is having trouble right now. Please go back to the app and try again.",
}: {
  message?: string;
}) {
  return (
    <main className="auth-page">
      <section aria-live="polite" className="auth-card" role="alert">
        <div className="auth-form">
          <div className="auth-verify-badge">
            <AlertTriangle aria-hidden="true" size={15} />
            <span>Temporarily unavailable</span>
          </div>
          <h1>Kira accounts is having trouble</h1>
          <p className="auth-copy">{message}</p>
        </div>
      </section>
    </main>
  );
}
