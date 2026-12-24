# Workspace access

Registration creates a personal workspace and an owner membership. A user can join multiple workspaces. The active session determines which workspace each API request can access.

## Invite a collaborator

1. Open **Workspaces** as the owner. Enter the recipient's email address and select a role.
2. Share the one-time code privately. The recipient must use the invited email and redeem the code within 24 hours.
3. Grant individual repositories to members who need source access. For a client handover, use a viewer account without repository grants and assign the client when publishing the delivery.
4. Cancel unused invitations or revoke membership from the team list. Replacing a role or grant invalidates the old membership session. Have the user sign in again and select the workspace.

| Role | Workspace permissions |
| --- | --- |
| Owner | Manage invitations, membership and repository grants. All admin permissions apply. |
| Admin | Manage workspace repositories, review and publish drafts, and view usage. |
| Member | Search and draft from explicitly granted repositories. Record setup results when assigned. |
| Viewer | View granted repository listings and details. Review and decide assigned deliveries. |

Each user's encrypted model credentials are personal across their workspaces. A client assignment grants access to the reviewed copy. The internal draft, source excerpts and provider settings stay separate.

## Session lifecycle

Browser sessions use HTTP-only cookies and expire after seven days. The web client attaches the active workspace ID to detect stale tabs. Non-browser clients can use the opaque bearer token returned by login. Joining or switching workspaces replaces the session. Logging out revokes it.

The self-hosted server migrates legacy organization membership at startup. Review repository assignments after migration. Set APP_ORIGIN to the deployed frontend origin for production.

See [authentication middleware](../packages/server/src/middleware/auth.js) and [workspace routes](../packages/server/src/routes/workspaces.routes.js) for enforcement.
