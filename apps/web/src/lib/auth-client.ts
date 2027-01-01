import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { adminClient, emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

import { getApiBaseUrl } from "./api-url";
import { ac, KIRA_ROLES } from "./permissions";

export const authClient = createAuthClient({
  baseURL: `${getApiBaseUrl()}/auth`,
  fetchOptions: { credentials: "include" },
  plugins: [
    adminClient({
      ac,
      roles: KIRA_ROLES,
    }),
    emailOTPClient(),
    oauthProviderClient(),
  ],
});
