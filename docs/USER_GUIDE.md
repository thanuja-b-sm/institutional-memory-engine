# How to use Institutional Memory

Institutional Memory is a workspace for a team's records and the evidence behind decisions. A library can store lending procedures, a support team can store escalation policies, and an engineering team can store decisions and incident reviews. Each workspace uses the same screens.

## Start with your own workspace

Sign in with the email and password your workspace operator gave you. To create a workspace as an owner or admin, open the workspace menu, choose **New workspace**, and enter its name. The new workspace opens immediately. Use the same menu to switch between workspaces. The bundled public-record investigation is optional sample data.

A local operator with database access can create an empty workspace and give an existing active app account owner access. Run this from the repository root after applying migrations.

```bash
PYTHONPATH=backend backend/.venv/bin/python -m app.create_workspace \
  --name "Library operations" --slug library-operations \
  --owner-email owner@example.com
```

Use the owner's existing app email in the command. Reload and select the new workspace. On an installation without an account, omit `--owner-email` to create the workspace, then provision the first owner.

```bash
PYTHONPATH=backend backend/.venv/bin/python -m app.create_user \
  --org org-library-operations --role owner \
  --email owner@example.com --name "Library operator"
```

The account script prompts for the password. See the [team setup guide](TEAM_SETUP.md) if the local services or database still need setup.

## The day-to-day workflow

1. **Overview** shows the current workspace, how to add or search its documents, and any findings available to review.
2. **Documents** is the library. Upload a PDF with selectable text, TXT, or CSV. Open a document to see its passages, download the original, or choose **Search this document**. A viewer can read and download documents. An owner, admin, or member can upload them.
3. **Search** finds matching passages in the documents you select. For example, enter *evening book drop* to find the corresponding procedure and handover notes. Open a result to read the passage and its source. This works without a Google key. With Gemini configured, authorized users can request a draft comparison of what was recommended, what changed, and what a later review found. That comparison is a narrower workflow than document search. Check its citations before using the draft.
4. **Findings** are saved from Overview or from a Search result using **Save as finding**. Choose the supporting passages, then save the finding. From Overview, open a finding to read its sources, edit it, mark it reviewed, archive it, or restore it. Editing a reviewed finding returns it to the open list for another review.
5. **Graph** opens on the map. Use **Full screen** for more space or **Record list** to browse by name. **Timeline** shows dated records that are already in the workspace. Both may be empty in a new workspace. Uploads add searchable text. Existing graph and timeline records come from imports.

Copy the address of an open document, finding, or graph record to share it with a workspace member. The link opens the same record after sign-in.

## What you can manage in the browser

| Record | Create and read | Change | Remove |
| --- | --- | --- | --- |
| Documents | Upload, open passages, and download the original | Edit title and department | Archive or restore |
| Findings | Write a finding or save one with supporting passages from Search | Edit text or evidence, mark reviewed, or reopen | Archive or restore |
| Workspaces | Owners and admins can create a workspace. Members can open a workspace they belong to. | Switch in the workspace menu | Workspace deletion is unavailable |
| Timeline and graph records | Browse imported records | Browser editing is unavailable | Browser deletion is unavailable |

Owners, admins, and members can manage documents and findings. Viewers can open records and search passages. Archived documents leave the active library and Search, and existing citations and original files remain readable. Use **Show archived documents** or **Show archived findings** to restore an item.

## Prototype verification still needed

Run the upload, search, citation, and review workflow with a teammate’s own records. A live Gemini comparison still needs a configured key and a citation check on the result.
