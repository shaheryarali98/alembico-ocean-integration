# Ocean SMART on FHIR Allowlist Request

**Send this to Ocean Support:** https://ocean.tips/support  
**Or submit a ticket:** https://cognisantmd.freshdesk.com/support/tickets/new

---

## Subject: Request to Allowlist SMART on FHIR Server for Site #9723

Hi Ocean Support Team,

We are implementing a SMART on FHIR integration for **Alembico** and need our FHIR server endpoints added to the Ocean allowlist for SMART App Launch.

### Site Information
- **Ocean Site Number:** 9723
- **Environment:** Test (test.cognisantmd.com)
- **Organization:** Alembico

### SMART Server Endpoints (to be allowlisted)

**Base FHIR URL (issuer):**
```
https://dev.alembico.com/fhir
```

**Discovery Endpoints:**
| Endpoint | URL |
|---|---|
| SMART Configuration | `https://dev.alembico.com/.well-known/smart-configuration` |
| OpenID Configuration | `https://dev.alembico.com/.well-known/openid-configuration` |
| JWKS (JSON Web Key Set) | `https://dev.alembico.com/jwks` |
| Authorization | `https://dev.alembico.com/authorize` |
| Token | `https://dev.alembico.com/token` |

**FHIR Resource Endpoints:**
| Endpoint | URL |
|---|---|
| Capability Statement | `https://dev.alembico.com/fhir/metadata` |
| Patient Read | `https://dev.alembico.com/fhir/Patient/{id}` |
| Patient $everything | `https://dev.alembico.com/fhir/Patient/{id}/$everything` |

### FHIR Messaging Endpoint (for receiving referrals)
```
https://dev.alembico.com/fhir/$process-messages
```

### OAuth2 Client Credentials
- **Client ID:** `alembico-ocean-client`
- **Client Secret:** Will be shared securely upon request
- **Supported Grant Type:** `authorization_code`
- **Token Signing:** RS256 (RSA, public key available at JWKS endpoint)

### Additional Configuration Requested
1. **SMART App Launch:** Please configure for EHR contextual launch with patient context
2. **Patient data endpoint:** We support both `Patient.read` and `$everything` operation
3. **Referral events:** We'd like to receive all eReferral events:
   - `add-service-request`
   - `notify-update-service-request`
   - `revoke-service-request`
   - `send-communication-from-requester`
   - `notify-add-service-request`

### What We Need From Ocean
1. Our FHIR server URL added to the trusted issuers allowlist
2. A **Client ID** issued by Ocean for our server (if different from our self-issued one)
3. **OAuth2 credentials** (Client ID + Secret) for us to call Ocean's FHIR API
4. Confirmation of the integration setup in the Ocean admin panel

Thank you,  
Alembico Integration Team

---

## NOTES FOR INTERNAL USE

### Current Blocker
When launching Ocean SMART via:
```
https://test.cognisantmd.com/sso/smart/auth?siteNum=9723&iss=https://dev.alembico.com/fhir&action=referDirect
```
Ocean returns: **"The issuer of the token is not one of the Ocean's trusted issuers."**

This is because Ocean maintains an allowlist of trusted SMART server URLs.
Our URL has not been added yet.

### What Ocean Needs To Do (their side)
Per their docs (https://support.cognisantmd.com/hc/en-us/articles/4405571566861):
> "Provide the Ocean team with the SMART server's endpoints so that they can be added to the Ocean allowlist"

### After Ocean Responds
1. Update `.env` BASE_URL to match the allowlisted URL
2. If Ocean provides a different Client ID, update `CLIENT_ID` in `.env`
3. Store Ocean's OAuth2 credentials for calling their API
4. Test the full SMART launch flow
