"use client";

import {
  ArrowLeft,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AuthLoader } from "@/components/auth-loader";
import { ErrorBanner } from "@/components/error-banner";
import { ServiceUnavailable } from "@/components/service-unavailable";
import { clientApiFetch } from "@/lib/api-url";

const LINE_SPLIT_RE = /\r?\n/;
const DEFAULT_DISCOVERY_URL =
  "https://accounts.kira.pics/api/auth/.well-known/openid-configuration";

export interface AdminOAuthClientRecord {
  application_type?: string;
  client_id: string;
  client_name?: string | null;
  client_secret?: string;
  client_uri?: string | null;
  disabled?: boolean | null;
  enable_end_session?: boolean | null;
  post_logout_redirect_uris?: string[] | null;
  redirect_uris: string[];
  scope?: string | null;
  skip_consent?: boolean | null;
  token_endpoint_auth_method?: string | null;
}

const CLIENT_PRESETS = [
  {
    client_name: "Kira Forms",
    client_uri: "https://forms.kira.pics",
    id: "forms",
    label: "Preset: forms.kira.pics",
    redirect_uris: ["https://forms.kira.pics/api/auth/callback/kira"],
    skip_consent: true,
  },
  {
    client_name: "Kira Booking",
    client_uri: "https://booking.kira.pics",
    id: "booking",
    label: "Preset: booking.kira.pics",
    redirect_uris: ["https://booking.kira.pics/api/auth/callback/kira"],
    skip_consent: true,
  },
  {
    client_name: "Kira Portfolio",
    client_uri: "https://portfolio.kira.pics",
    id: "portfolio",
    label: "Preset: portfolio.kira.pics",
    redirect_uris: ["https://portfolio.kira.pics/api/auth/callback/kira"],
    skip_consent: true,
  },
] as const;

interface RevealedSecret {
  clientId: string;
  clientName: string;
  clientSecret: string;
}

function parseLines(raw: string): string[] {
  return raw
    .split(LINE_SPLIT_RE)
    .map((line) => line.trim())
    .filter(Boolean);
}

async function copyText(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copied.`);
  } catch {
    toast.error(`Could not copy ${label.toLowerCase()}.`);
  }
}

function OAuthClientRow({
  busy,
  client,
  confirmDelete,
  editing,
  editEndSession,
  editName,
  editRedirects,
  editSkipConsent,
  onCancelDelete,
  onCancelEdit,
  onConfirmDelete,
  onDelete,
  onEditEndSessionChange,
  onEditNameChange,
  onEditRedirectsChange,
  onEditSkipConsentChange,
  onRotateSecret,
  onSaveEdit,
  onStartEdit,
  onToggleDisabled,
}: {
  busy: boolean;
  client: AdminOAuthClientRecord;
  confirmDelete: boolean;
  editing: boolean;
  editEndSession: boolean;
  editName: string;
  editRedirects: string;
  editSkipConsent: boolean;
  onCancelDelete: () => void;
  onCancelEdit: () => void;
  onConfirmDelete: (clientId: string) => void;
  onDelete: (clientId: string) => void;
  onEditEndSessionChange: (checked: boolean) => void;
  onEditNameChange: (value: string) => void;
  onEditRedirectsChange: (value: string) => void;
  onEditSkipConsentChange: (checked: boolean) => void;
  onRotateSecret: (client: AdminOAuthClientRecord) => void;
  onSaveEdit: (clientId: string) => void;
  onStartEdit: (client: AdminOAuthClientRecord) => void;
  onToggleDisabled: (client: AdminOAuthClientRecord) => void;
}) {
  const handleCopyId = useCallback(() => {
    copyText(client.client_id, "Client ID");
  }, [client.client_id]);

  const handleEditClick = useCallback(() => {
    onStartEdit(client);
  }, [client, onStartEdit]);

  const handleToggleClick = useCallback(() => {
    onToggleDisabled(client);
  }, [client, onToggleDisabled]);

  const handleRotateClick = useCallback(() => {
    onRotateSecret(client);
  }, [client, onRotateSecret]);

  const handleDeletePrompt = useCallback(() => {
    onConfirmDelete(client.client_id);
  }, [client.client_id, onConfirmDelete]);

  const handleDeleteConfirm = useCallback(() => {
    onDelete(client.client_id);
  }, [client.client_id, onDelete]);

  const handleSaveClick = useCallback(() => {
    onSaveEdit(client.client_id);
  }, [client.client_id, onSaveEdit]);

  const handleNameInput = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      onEditNameChange(event.target.value);
    },
    [onEditNameChange]
  );

  const handleRedirectsInput = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      onEditRedirectsChange(event.target.value);
    },
    [onEditRedirectsChange]
  );

  const handleSkipChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      onEditSkipConsentChange(event.target.checked);
    },
    [onEditSkipConsentChange]
  );

  const handleEndSessionChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      onEditEndSessionChange(event.target.checked);
    },
    [onEditEndSessionChange]
  );

  return (
    <article className="grid gap-3 rounded-2xl border border-[var(--kira-line)] bg-[var(--kira-surface-panel)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <KeyRound aria-hidden="true" size={15} />
          <strong>{client.client_name || client.client_id}</strong>
          <span
            className={`status-pill ${client.disabled ? "is-warn" : "is-active"}`}
          >
            {client.disabled ? "Disabled" : "Active"}
          </span>
          {client.skip_consent ? (
            <span className="status-pill">Skip consent</span>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="button button-secondary"
            onClick={handleCopyId}
            type="button"
          >
            <Copy aria-hidden="true" size={14} />
            <span>Copy ID</span>
          </button>
          <button
            className="button button-secondary"
            disabled={busy}
            onClick={handleEditClick}
            type="button"
          >
            <span>Edit</span>
          </button>
          <button
            className="button button-secondary"
            disabled={busy}
            onClick={handleToggleClick}
            type="button"
          >
            <span>{client.disabled ? "Enable" : "Disable"}</span>
          </button>
          <button
            className="button button-secondary"
            disabled={busy}
            onClick={handleRotateClick}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={14} />
            <span>Rotate secret</span>
          </button>
          {confirmDelete ? (
            <>
              <button
                className="button button-danger"
                disabled={busy}
                onClick={handleDeleteConfirm}
                type="button"
              >
                <span>Confirm delete</span>
              </button>
              <button
                className="button button-secondary"
                disabled={busy}
                onClick={onCancelDelete}
                type="button"
              >
                <span>Cancel</span>
              </button>
            </>
          ) : (
            <button
              className="button button-danger"
              disabled={busy}
              onClick={handleDeletePrompt}
              type="button"
            >
              <Trash2 aria-hidden="true" size={14} />
              <span>Delete</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-1 text-[var(--kira-ink-soft)] text-xs">
        <div className="break-all">
          Client ID: <code>{client.client_id}</code>
        </div>
        <div className="break-all">
          Redirect URIs:{" "}
          {client.redirect_uris.map((uri) => (
            <code className="mr-2" key={uri}>
              {uri}
            </code>
          ))}
        </div>
      </div>

      {editing ? (
        <div className="grid gap-3 border-[var(--kira-line)] border-t pt-3">
          <div className="auth-field">
            <label htmlFor={`edit-name-${client.client_id}`}>App name</label>
            <input
              id={`edit-name-${client.client_id}`}
              onChange={handleNameInput}
              value={editName}
            />
          </div>
          <div className="auth-field">
            <label htmlFor={`edit-redirects-${client.client_id}`}>
              Redirect URIs, one per line
            </label>
            <textarea
              id={`edit-redirects-${client.client_id}`}
              onChange={handleRedirectsInput}
              value={editRedirects}
            />
          </div>
          <div className="flex flex-wrap gap-4">
            <label className="toggle-row">
              <input
                checked={editSkipConsent}
                onChange={handleSkipChange}
                type="checkbox"
              />
              <span>Skip consent</span>
            </label>
            <label className="toggle-row">
              <input
                checked={editEndSession}
                onChange={handleEndSessionChange}
                type="checkbox"
              />
              <span>Allow RP-initiated logout</span>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className="button button-primary"
              disabled={busy}
              onClick={handleSaveClick}
              type="button"
            >
              Save changes
            </button>
            <button
              className="button button-secondary"
              disabled={busy}
              onClick={onCancelEdit}
              type="button"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function AdminOAuthApps() {
  const [clients, setClients] = useState<AdminOAuthClientRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [unreachable, setUnreachable] = useState(false);

  const [clientName, setClientName] = useState("");
  const [clientUri, setClientUri] = useState("");
  const [redirectUrisText, setRedirectUrisText] = useState("");
  const [skipConsent, setSkipConsent] = useState(true);
  const [enableEndSession, setEnableEndSession] = useState(false);
  const [creating, setCreating] = useState(false);

  const [revealed, setRevealed] = useState<RevealedSecret | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editRedirects, setEditRedirects] = useState("");
  const [editSkipConsent, setEditSkipConsent] = useState(false);
  const [editEndSession, setEditEndSession] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadClients = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    const result = await clientApiFetch<{ clients: AdminOAuthClientRecord[] }>(
      "/api/admin/oauth-clients"
    );
    if (!result.ok) {
      if (result.unreachable) {
        setUnreachable(true);
      } else {
        setLoadError(result.error || "Failed to load OAuth apps.");
      }
      setIsLoading(false);
      return;
    }
    setClients(result.data.clients);
    setUnreachable(false);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    loadClients();
  }, [loadClients]);

  const handlePresetClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      const { presetId } = event.currentTarget.dataset;
      const preset = CLIENT_PRESETS.find((item) => item.id === presetId);
      if (!preset) {
        return;
      }
      setClientName(preset.client_name);
      setClientUri(preset.client_uri);
      setRedirectUrisText(preset.redirect_uris.join("\n"));
      setSkipConsent(preset.skip_consent);
      setEnableEndSession(false);
    },
    []
  );

  const handleCreate = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      const name = clientName.trim();
      const redirectUris = parseLines(redirectUrisText);
      if (!name) {
        toast.error("App name is required.");
        return;
      }
      if (redirectUris.length === 0) {
        toast.error("At least one redirect URI is required.");
        return;
      }

      setCreating(true);
      const result = await clientApiFetch<{ client: AdminOAuthClientRecord }>(
        "/api/admin/oauth-clients",
        {
          body: JSON.stringify({
            client_name: name,
            ...(clientUri.trim() ? { client_uri: clientUri.trim() } : {}),
            enable_end_session: enableEndSession,
            redirect_uris: redirectUris,
            skip_consent: skipConsent,
            token_endpoint_auth_method: "client_secret_basic",
          }),
          method: "POST",
        }
      );
      setCreating(false);

      if (!result.ok) {
        if (result.unreachable) {
          setUnreachable(true);
        } else {
          toast.error(result.error || "Could not register OAuth app.");
        }
        return;
      }

      if (result.data.client.client_secret) {
        setRevealed({
          clientId: result.data.client.client_id,
          clientName: result.data.client.client_name ?? name,
          clientSecret: result.data.client.client_secret,
        });
      }
      setClientName("");
      setClientUri("");
      setRedirectUrisText("");
      toast.success(`Registered ${result.data.client.client_name ?? name}.`);
      await loadClients();
    },
    [
      clientName,
      clientUri,
      enableEndSession,
      loadClients,
      redirectUrisText,
      skipConsent,
    ]
  );

  const startEdit = useCallback((client: AdminOAuthClientRecord) => {
    setEditingId(client.client_id);
    setEditName(client.client_name ?? "");
    setEditRedirects(client.redirect_uris.join("\n"));
    setEditSkipConsent(Boolean(client.skip_consent));
    setEditEndSession(Boolean(client.enable_end_session));
    setConfirmDeleteId(null);
  }, []);

  const handleSaveEdit = useCallback(
    async (clientId: string) => {
      const redirectUris = parseLines(editRedirects);
      if (!editName.trim() || redirectUris.length === 0) {
        toast.error("Name and at least one redirect URI are required.");
        return;
      }
      setBusyId(clientId);
      const result = await clientApiFetch<{ client: AdminOAuthClientRecord }>(
        `/api/admin/oauth-clients/${encodeURIComponent(clientId)}`,
        {
          body: JSON.stringify({
            client_name: editName.trim(),
            enable_end_session: editEndSession,
            redirect_uris: redirectUris,
            skip_consent: editSkipConsent,
          }),
          method: "PATCH",
        }
      );
      setBusyId(null);
      if (!result.ok) {
        if (result.unreachable) {
          setUnreachable(true);
        } else {
          toast.error(result.error || "Could not update OAuth app.");
        }
        return;
      }
      setEditingId(null);
      toast.success("OAuth app updated.");
      await loadClients();
    },
    [editEndSession, editName, editRedirects, editSkipConsent, loadClients]
  );

  const handleToggleDisabled = useCallback(
    async (client: AdminOAuthClientRecord) => {
      setBusyId(client.client_id);
      const result = await clientApiFetch<{ client: AdminOAuthClientRecord }>(
        `/api/admin/oauth-clients/${encodeURIComponent(client.client_id)}`,
        {
          body: JSON.stringify({ disabled: !client.disabled }),
          method: "PATCH",
        }
      );
      setBusyId(null);
      if (!result.ok) {
        if (result.unreachable) {
          setUnreachable(true);
        } else {
          toast.error(result.error || "Could not update status.");
        }
        return;
      }
      toast.success(
        client.disabled ? "OAuth app enabled." : "OAuth app disabled."
      );
      await loadClients();
    },
    [loadClients]
  );

  const handleRotateSecret = useCallback(
    async (client: AdminOAuthClientRecord) => {
      setBusyId(client.client_id);
      const result = await clientApiFetch<{
        client_id: string;
        client_secret: string;
      }>(
        `/api/admin/oauth-clients/${encodeURIComponent(client.client_id)}/rotate-secret`,
        {
          body: JSON.stringify({}),
          method: "POST",
        }
      );
      setBusyId(null);
      if (!result.ok) {
        if (result.unreachable) {
          setUnreachable(true);
        } else {
          toast.error(result.error || "Could not rotate client secret.");
        }
        return;
      }
      setRevealed({
        clientId: result.data.client_id,
        clientName: client.client_name ?? client.client_id,
        clientSecret: result.data.client_secret,
      });
      toast.success("Client secret rotated. Copy the new secret now.");
    },
    []
  );

  const handleDelete = useCallback(
    async (clientId: string) => {
      setBusyId(clientId);
      const result = await clientApiFetch<{ ok: boolean }>(
        `/api/admin/oauth-clients/${encodeURIComponent(clientId)}`,
        { method: "DELETE" }
      );
      setBusyId(null);
      if (!result.ok) {
        if (result.unreachable) {
          setUnreachable(true);
        } else {
          toast.error(result.error || "Could not delete OAuth app.");
        }
        return;
      }
      setConfirmDeleteId(null);
      if (revealed?.clientId === clientId) {
        setRevealed(null);
      }
      toast.success("OAuth app deleted.");
      await loadClients();
    },
    [loadClients, revealed?.clientId]
  );

  const handleCopyDiscovery = useCallback(() => {
    copyText(DEFAULT_DISCOVERY_URL, "Discovery URL");
  }, []);
  const handleCopyRevealedId = useCallback(() => {
    if (revealed) {
      copyText(revealed.clientId, "Client ID");
    }
  }, [revealed]);
  const handleCopyRevealedSecret = useCallback(() => {
    if (revealed) {
      copyText(revealed.clientSecret, "Client secret");
    }
  }, [revealed]);
  const handleDismissRevealed = useCallback(() => setRevealed(null), []);
  const handleCancelDelete = useCallback(() => setConfirmDeleteId(null), []);
  const handleCancelEdit = useCallback(() => setEditingId(null), []);

  const handleDismissLoadError = useCallback(() => setLoadError(""), []);
  const handleCreateNameChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setClientName(event.target.value);
    },
    []
  );
  const handleCreateUriChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setClientUri(event.target.value);
    },
    []
  );
  const handleCreateRedirectsChange = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      setRedirectUrisText(event.target.value);
    },
    []
  );
  const handleCreateSkipChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setSkipConsent(event.target.checked);
    },
    []
  );
  const handleCreateEndSessionChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setEnableEndSession(event.target.checked);
    },
    []
  );

  if (unreachable) {
    return <ServiceUnavailable />;
  }

  let clientsContent: React.ReactNode;
  if (isLoading) {
    clientsContent = <AuthLoader label="Loading registered OAuth apps…" />;
  } else if (clients.length === 0) {
    clientsContent = (
      <div className="rounded-2xl border border-[var(--kira-line)] border-dashed px-4 py-8 text-center">
        <p className="m-0 font-semibold text-sm">
          No OAuth apps registered yet
        </p>
        <p className="muted-copy">
          Use a preset above or fill out the form to register a client.
        </p>
      </div>
    );
  } else {
    clientsContent = (
      <div className="grid gap-3">
        {clients.map((client) => (
          <OAuthClientRow
            busy={busyId === client.client_id}
            client={client}
            confirmDelete={confirmDeleteId === client.client_id}
            editEndSession={editEndSession}
            editing={editingId === client.client_id}
            editName={editName}
            editRedirects={editRedirects}
            editSkipConsent={editSkipConsent}
            key={client.client_id}
            onCancelDelete={handleCancelDelete}
            onCancelEdit={handleCancelEdit}
            onConfirmDelete={setConfirmDeleteId}
            onDelete={handleDelete}
            onEditEndSessionChange={setEditEndSession}
            onEditNameChange={setEditName}
            onEditRedirectsChange={setEditRedirects}
            onEditSkipConsentChange={setEditSkipConsent}
            onRotateSecret={handleRotateSecret}
            onSaveEdit={handleSaveEdit}
            onStartEdit={startEdit}
            onToggleDisabled={handleToggleDisabled}
          />
        ))}
      </div>
    );
  }

  return (
    <main className="account-page">
      <div className="grid gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link
              className="mb-2 inline-flex min-h-[44px] items-center gap-1.5 text-[var(--kira-ink-soft)] text-sm underline underline-offset-4"
              href="/"
            >
              <ArrowLeft aria-hidden="true" size={15} />
              <span>Back to account</span>
            </Link>
            <h1 className="m-0 font-[family-name:var(--kira-display)] font-bold text-3xl">
              OAuth Clients
            </h1>
            <p className="muted-copy">
              Register and manage apps that sign in through Kira Accounts.
            </p>
          </div>
          <button
            className="button button-secondary"
            onClick={handleCopyDiscovery}
            type="button"
          >
            <Copy aria-hidden="true" size={14} />
            <span>Copy discovery URL</span>
          </button>
        </div>

        <section className="panel-card grid gap-2">
          <strong className="text-sm">OpenID Discovery URL</strong>
          <code className="code-chip">{DEFAULT_DISCOVERY_URL}</code>
        </section>

        {revealed ? (
          <section
            aria-live="polite"
            className="panel-card grid gap-3 border-[var(--kira-accent)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong>
                  One-time client credentials — {revealed.clientName}
                </strong>
                <p className="muted-copy">
                  Save the client secret now. It is hashed in the database and
                  cannot be shown again.
                </p>
              </div>
              <button
                className="button button-secondary"
                onClick={handleDismissRevealed}
                type="button"
              >
                Dismiss
              </button>
            </div>
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <code className="code-chip min-w-0 flex-1">
                  CLIENT_ID={revealed.clientId}
                </code>
                <button
                  className="button button-secondary"
                  onClick={handleCopyRevealedId}
                  type="button"
                >
                  <Copy aria-hidden="true" size={14} />
                  <span>Copy ID</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="code-chip min-w-0 flex-1">
                  CLIENT_SECRET={revealed.clientSecret}
                </code>
                <button
                  className="button button-secondary"
                  onClick={handleCopyRevealedSecret}
                  type="button"
                >
                  <Copy aria-hidden="true" size={14} />
                  <span>Copy secret</span>
                </button>
              </div>
            </div>
          </section>
        ) : null}

        <section className="panel-card grid gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="m-0 font-[family-name:var(--kira-display)] font-bold text-xl">
                Register OAuth 2.1 / OIDC App
              </h2>
              <p className="muted-copy">
                Create confidential PKCE clients for Kira apps.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {CLIENT_PRESETS.map((preset) => (
                <button
                  className="button button-secondary"
                  data-preset-id={preset.id}
                  key={preset.id}
                  onClick={handlePresetClick}
                  type="button"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <form className="auth-fields" onSubmit={handleCreate}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="auth-field">
                <label htmlFor="oauth-client-name">App name</label>
                <input
                  id="oauth-client-name"
                  onChange={handleCreateNameChange}
                  placeholder="Kira Forms"
                  required
                  value={clientName}
                />
              </div>
              <div className="auth-field">
                <label htmlFor="oauth-client-uri">
                  App homepage URL (optional)
                </label>
                <input
                  id="oauth-client-uri"
                  onChange={handleCreateUriChange}
                  placeholder="https://forms.kira.pics"
                  type="url"
                  value={clientUri}
                />
              </div>
            </div>

            <div className="auth-field">
              <label htmlFor="oauth-redirect-uris">
                Redirect URIs, one per line
              </label>
              <textarea
                id="oauth-redirect-uris"
                onChange={handleCreateRedirectsChange}
                placeholder="https://forms.kira.pics/api/auth/callback/kira"
                required
                value={redirectUrisText}
              />
            </div>

            <div className="flex flex-wrap gap-4">
              <label className="toggle-row">
                <input
                  checked={skipConsent}
                  onChange={handleCreateSkipChange}
                  type="checkbox"
                />
                <span>Skip consent screen (first-party 1-click sign-in)</span>
              </label>
              <label className="toggle-row">
                <input
                  checked={enableEndSession}
                  onChange={handleCreateEndSessionChange}
                  type="checkbox"
                />
                <span>Allow RP-initiated logout</span>
              </label>
            </div>

            <div>
              <button
                className="button button-primary"
                disabled={creating}
                type="submit"
              >
                <Plus aria-hidden="true" size={16} />
                <span>{creating ? "Registering…" : "Register OAuth App"}</span>
              </button>
            </div>
          </form>
        </section>

        <section className="panel-card grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="m-0 font-[family-name:var(--kira-display)] font-bold text-xl">
              Registered OAuth Apps ({clients.length})
            </h2>
            <button
              className="button button-secondary"
              disabled={isLoading}
              onClick={loadClients}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={15} />
              <span>Refresh</span>
            </button>
          </div>

          {loadError ? (
            <ErrorBanner
              message={loadError}
              onDismiss={handleDismissLoadError}
            />
          ) : null}

          {clientsContent}
        </section>
      </div>
    </main>
  );
}
