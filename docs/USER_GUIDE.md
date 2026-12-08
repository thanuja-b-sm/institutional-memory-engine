# End-to-end user guide

[Local runbook](TEAM_SETUP.md) · [Progress tracker](ROADMAP.md) · [Requirements](requirements.md)

## 1. Sign in and open a workspace · B01

An operator [provisions the first workspace and owner](DATABASE_MIGRATIONS.md#provision-the-first-workspace-and-owner). Sign in at [the local app](http://127.0.0.1:5173) and choose **Dispatch** from the workspace menu. Owners and admins can also select **New workspace**. [B01](ROADMAP.md#b01--clean-repository-baseline)

## 2. Manage access · W01

Open the workspace menu, then **Workspace settings**. To rename Dispatch, enter **Dispatch QA** and select **Save name**.

In **Members**, enter the email of an existing account, such as `teammate@example.com`, choose **Viewer**, and select **Add member**. Viewers can search, read, and download. Change the role to **Member** to allow uploads and finding edits. To revoke access, choose **Remove**, then **Confirm removal**. The change applies on the teammate’s next request. If the teammate opens a workspace link and sees an access message after being added, select **Refresh access**. [W01](ROADMAP.md#w01--workspace-management) · [WS-01](requirements.md#1-ws-01--workspace-access)

## 3. Upload a document · B01

In **Documents**, choose a text-based PDF, UTF-8 TXT, or CSV. For a quick check, save a file named `handover.txt` with this line:

```text
Sign the dispatch log before handing over the closing shift.
```

Upload it and open its record. The extracted text appears in the document detail, and **Download original** returns the uploaded file. The same file in the same workspace resolves to the existing upload. [B01](ROADMAP.md#b01--clean-repository-baseline) · [E01 follow-up](ROADMAP.md#e01--evidence-intake-and-citation-navigation)

## 4. Search and save a cited finding · B01

1. Open `handover.txt` and select **Search this document**. Enter `dispatch log`, then select **Find passages**.
2. Open the matching passage and verify the wording.
3. Select **Save as finding**, enter **Verify closing-shift sign-off** as the title and **The handover procedure requires a signed dispatch log.** as the finding. Keep the matching passage selected and save.
4. Open the finding from **Overview**, refresh, and select the citation again. Share the finding URL with another authorized workspace user. [B01](ROADMAP.md#b01--clean-repository-baseline)

## 5. Review or archive · B01

Open the finding and choose **Mark as reviewed**. Editing its content reopens it for review. In **Documents**, open **Edit document** and choose **Archive document** to exclude it from search. Use **Show archived documents** to reopen or restore it. Existing citations remain readable. [B01](ROADMAP.md#b01--clean-repository-baseline)

For the planned decision review and Gemini workflows, see [D01](ROADMAP.md#d01--decisions-incidents-and-review-history) and [R01](ROADMAP.md#r01--matching-and-gemini-review).
