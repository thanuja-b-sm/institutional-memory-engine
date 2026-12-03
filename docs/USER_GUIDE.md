# How to use Institutional Memory

Institutional Memory is a workspace for a team's records and the evidence behind decisions. A library can store lending procedures, a support team can store escalation policies, and an engineering team can store decisions and incident reviews. Each workspace uses the same screens.

## Start with your own workspace

An app user signs in with an email and password provided by the workspace operator. The workspace selector appears when the account has access to more than one workspace. The bundled public-record investigation is optional sample data.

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
4. **Findings** are saved records that can be marked reviewed or reopened from Overview. Search and AI drafts are temporary. The browser does not yet have a way to create, edit, or save a finding from a draft.
5. **Timeline** shows events already in the workspace. **Related records** shows existing links between records, with an optional map. Both can be empty in a new workspace. Uploads add document text and do not create events or links.

## CRUD in the current build

| Record | Create | Read | Update | Delete |
| --- | --- | --- | --- | --- |
| Documents | Upload in the browser | List, read passages, download original | Missing. A changed file uploads as a separate document. | Missing |
| Findings | Operator import | Open from Overview and inspect cited passages | Review status only | Missing |
| Timeline events and related records | Operator import | Browse existing records | Missing | Missing |
| Workspaces | Server console | Open or switch in the browser | Missing | Missing |
| Accounts and memberships | Server console creates accounts and their initial memberships. Workspace creation can give an existing account owner access. | Sign in and view your own active sign-ins | No browser membership or profile administration | Users can sign out individual sessions. Account deletion is missing. |

## What to build next

1. **Document management.** Let authorized members rename a document, correct its metadata, and archive or restore it. Then add replacement as a new version so old citations keep opening the exact passage they referenced. Decide how permanent deletion should work for records with references before adding a delete button.
2. **Finding management.** Let someone write a finding or save a comparison as a draft, attach source passages, edit the draft, and request review. Let owners archive findings that should leave the active list.
3. **Workspace administration.** Decide who can create or rename a workspace and manage membership in the browser. Add those controls if the prototype needs self-service teams. Keep editing for timeline events and related records behind a concrete use case.
4. **Prove the workflow on a team's own records.** Have someone upload several documents, find a passage, and explain the answer with the app closed afterward. Check how often search returns a useful passage. Verify an actual Gemini request separately once a key is configured.

A practical first release is a maintainable document library with source-linked findings and a review workflow. Those are the records a user needs for the path from upload to a decision they can find again.
