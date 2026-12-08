# W01 — Workspace management

Start after B01 is done. This chunk delivers [WS-01](../requirements.md#1-ws-01--workspace-access) and its setup and isolation checks. Track it in the [roadmap](../ROADMAP.md).

## User flow

1. An owner signs in, creates or opens a workspace, and renames it in workspace settings.
2. In **Members**, the owner enters a teammate's existing account email and chooses **Viewer** or **Member**.
3. The teammate signs in or refreshes their session and switches to the workspace.
4. The owner can change the teammate's role or remove access from the same panel.

Reuse the current workspace switcher and session refresh. Owners and admins see the settings and Members controls for the active workspace. Show current roles, pending requests, and actionable errors. After a rename, refresh the workspace name wherever it appears. When a refreshed session has no memberships, show a workspace access empty state with a sign-out action.

## API and data

Reuse `Organization` and `OrganizationMembership` and keep `organizationId` as the access boundary. The existing membership uniqueness constraint supports assignment retries. No schema migration is needed.

All routes below are relative to `/api/v1/organization/{organizationId}`.

| Method and path | Input | Result |
| --- | --- | --- |
| `PATCH /` | `{ name }` | Updated workspace. Trim and require 1–255 characters. |
| `GET /members` | — | `{ members }` with each membership ID, name, email, and role. |
| `POST /members` | `{ email, role }` | Membership for an existing active account. Return `201` for a new assignment and `200` for an identical retry. |
| `PATCH /members/{membershipId}` | `{ role }` | Updated member or viewer membership. |
| `DELETE /members/{membershipId}` | — | `204` after removing the member or viewer membership. |

Register the rename route at the workspace path without a trailing slash. Require the current session and owner or admin membership in the target workspace. Reuse trusted Origin and CSRF checks for mutations. Owner and admin assignments remain part of existing account provisioning. The Members panel displays those rows without role-change or removal controls.

Normalize email with the existing account helper and resolve one exact match. Return `404` for an unknown or inactive account and for membership IDs outside the target workspace. Return `409` if an assignment already exists with a different role and direct the user to the role-change control. Resolve concurrent insert retries using the existing uniqueness constraint. Authorization reads the current membership on subsequent requests, so a removed account loses access even with an existing sign-in session.

## Acceptance checks

- Create and rename a workspace. The new name appears in the header and switcher and survives refresh.
- Add an existing account as viewer. It can read, search, open a citation, and download an original. Upload and finding edits return `403`.
- Change the account to member and verify upload succeeds. Remove access and verify the same account cannot open a previously saved document or search its evidence.
- Exercise duplicate assignment, conflicting roles, inactive and unknown emails, attempts to modify owner or admin memberships, and a membership ID from another workspace.
- Verify the workspace list refreshes after access changes, including the case where the account loses its last membership.
