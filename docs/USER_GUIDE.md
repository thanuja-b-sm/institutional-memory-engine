# End-to-end user guide

[Local runbook](TEAM_SETUP.md) · [Progress tracker](ROADMAP.md) · [Requirements](requirements.md)

## 1. Sign in and open a workspace · B01

An operator [provisions the first workspace and owner](DATABASE_MIGRATIONS.md#provision-the-first-workspace-and-owner). Sign in at [the local app](http://127.0.0.1:5173) and choose **Dispatch** from the workspace menu. Owners and admins can also select **New workspace**. [B01](ROADMAP.md#b01--clean-repository-baseline)

## 2. Manage access · W01

Open the workspace menu, then **Workspace settings**. To rename Dispatch, enter **Dispatch QA** and select **Save name**.

In **Members**, enter the email of an existing account, such as `teammate@example.com`, choose **Viewer**, and select **Add member**. Viewers can search, read, and download. Change the role to **Member** to allow uploads and finding edits. To revoke access, choose **Remove**, then **Confirm removal**. The change applies on the teammate’s next request. If the teammate opens a workspace link and sees an access message after being added, select **Refresh access**. [W01](ROADMAP.md#w01--workspace-management) · [WS-01](requirements.md#1-ws-01--workspace-access)

## 3. Add and find evidence · EV-01

Open **Documents** and choose **Add evidence**. Drop or choose up to five files and select **Upload**. Use PDF with selectable text, UTF-8 TXT, CSV, or TSV. Select **Semicolon** for CSV exports that use semicolons. TSV always uses tabs. The uploader shows the effective file sizes and PDF page limit before submission.

Check each result. **Ready for search** opens the new source. **Already added** opens the existing one. To correct a rejected input, remove it from the queue and choose the corrected file. Use **Retry** for an interrupted transfer. If a PDF needs OCR, run OCR in a tool you trust and upload the searchable PDF.

You can also select **Write or paste a note**, enter a title and text, and choose **Save note**. Open the result to search the note or download it as TXT.

For a quick check, upload a file named `handover.txt` containing:

```text
Sign the dispatch log before handing over the closing shift.
```

Use **Find** in Documents to match the title or filename. Select the source to download the original or search its text. [EV-01 delivery](ROADMAP.md#ev-01--evidence-library-and-intake)

## 4. Search, save, and verify a cited finding

1. After intake, select **Find passages** for `handover.txt`. From Documents, open the source and select **Search in this source**. Enter `dispatch log`, then select **Find passages**.
2. Open the matching passage and verify the wording.
3. Select **Save as finding**, enter **Verify closing-shift sign-off** as the title and **The handover procedure requires a signed dispatch log.** as the finding. Keep the matching passage selected and save.
4. Open the finding from **Overview** and select its citation. Check the highlighted passage, its line range, and the surrounding text. Use **Download original** to compare with the uploaded file.
5. Select **Copy passage link** to share the exact passage with another workspace member. If they need to sign in, the app opens the passage after authentication.

## 5. Review or archive · B01

Open the finding and choose **Mark as reviewed**. Editing its content reopens it for review. In **Documents**, open **Manage document**, select **Archive document**, and confirm. In the library, set **Status** to **Archived** to reopen it. Use **Manage document** to restore it. Existing citations remain readable. [B01](ROADMAP.md#b01--clean-repository-baseline)

For Gemini delivery and retrieval verification, see [R01](ROADMAP.md#r01--matching-and-gemini-review).

## 5. Log incidents and review decisions

Open **Decisions** in the workspace header. Under **Incidents**, choose **Log incident**, enter what happened and when, and add any asset or lot identifiers. Use **Find matches** to open source passages and attach the ones that belong with the incident.

From an incident, choose **Choose a decision to review**. Search by identifier or keywords, then open a match or select a decision from the list. Choose **Review from this incident**. You can also start a review directly from an active decision. To register a decision for the first time, choose **Draft a decision**, fill in its details, and approve the initial version.

Use **Save draft** to continue later. To record an outcome, choose reaffirm, revise, or defer, add a reason, and select **Record outcome**. Find earlier versions, reviewers, reasons, and source passages under **Review history**. When another editor saves first, reload the current review and choose which draft to keep before retrying.

## 6. Compare evidence with Gemini

A workspace owner or admin can enable **Gemini review assistance** in **Workspace settings** after the server operator configures a key and confirms the workspace is approved for provider use.

Open a review for an approved decision and use **Find matches**. Under **Compare with Gemini**, select up to eight current passages and choose **Preview what will be sent**. Check the exact decision context and excerpts. Choose **Send selected excerpts** to request a comparison, then open the citations to check the findings against the original passages. Use **Evidence still needed** to see gaps. You can record a manual outcome if evidence is insufficient or Gemini is unavailable.
