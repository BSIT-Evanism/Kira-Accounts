import { defineRelations } from "drizzle-orm";
import {
  account,
  authRelations,
  jwks,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
  rateLimit,
  session,
  user,
  verification,
} from "./schema/auth";
import { bentoPage } from "./schema/bento";
import { staffAuditLog, staffGrant } from "./schema/staff";

const schema = {
  account,
  bentoPage,
  jwks,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
  rateLimit,
  session,
  staffAuditLog,
  staffGrant,
  user,
  verification,
};

export const relations = {
  ...defineRelations(schema),
  ...authRelations,
};
