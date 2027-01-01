export type PermissionKind =
  | "email"
  | "identity"
  | "offline"
  | "other"
  | "profile";

export interface Permission {
  detail: string;
  kind: PermissionKind;
  title: string;
}

const WHITESPACE = /\s+/;

const scopes: Record<string, Permission> = {
  email: {
    detail: "Your email address and whether it’s verified",
    kind: "email",
    title: "See your email",
  },
  offline_access: {
    detail: "Even when you’re not using it",
    kind: "offline",
    title: "Stay connected",
  },
  openid: {
    detail: "A private ID for your Kira account",
    kind: "identity",
    title: "Know it’s you",
  },
  profile: {
    detail: "Display name, @handle, avatar, creator role and page link",
    kind: "profile",
    title: "See your profile",
  },
};

// Apps can ask for single profile fields without asking for the whole scope.
const profileClaims: Record<string, string> = {
  "https://kira.pics/profile": "page link",
  "https://kira.pics/role": "creator role",
  name: "display name",
  picture: "avatar",
  preferred_username: "@handle",
};

/** Plain-language list of what an app is asking for. */
export function describePermissions(
  scope: string,
  claims: string[]
): Permission[] {
  const requested = scope.split(WHITESPACE).filter(Boolean);
  const list = requested.map(
    (name): Permission =>
      scopes[name] ?? { detail: name, kind: "other", title: "Extra access" }
  );
  if (requested.includes("profile")) {
    return list;
  }
  const fields = claims.flatMap((claim) => profileClaims[claim] ?? []);
  if (fields.length > 0) {
    list.push({
      detail: `Your ${fields.join(", ")}`,
      kind: "profile",
      title: "See parts of your profile",
    });
  }
  return list;
}
