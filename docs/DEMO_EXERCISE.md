# Weligama Learning Centre Network exercise

A fictional community network runs Saturday learning sessions. The lane to its usual hall sometimes floods, so the committee agreed to move classes to a partner hall and send one bulk SMS. The first relocation exposed a gap between sending the message and reaching families. Your team will reconstruct the original decision, verify what happened, record a revision, and hand the record over to someone who missed the meeting. All people, organisations, records, and figures in the exercise are fictional.

## Set up or reset the exercise

1. Follow [Team setup](TEAM_SETUP.md) to install dependencies. Give each team member a separate local installation for practice, or use one facilitator's installation for a shared walkthrough.
2. Use [Database setup](DATABASE_SETUP.md) to create a separate `institutional_memory_demo` database owned by your local app login and enable `vector` in it. In the PostgreSQL admin session, after the app login exists, run:

   ```sql
   CREATE DATABASE institutional_memory_demo OWNER ime_user;
   \connect institutional_memory_demo
   CREATE EXTENSION IF NOT EXISTS vector;
   ```

3. Set the root `.env` `DATABASE_URL` to the local demo database. Keep the same login, password and port from your local setup. Use `APP_ENV=development`, `EVIDENCE_STORAGE=local`, and `RETRIEVAL_PROFILE=keyword`. Set `EVIDENCE_DIRECTORY` to a dedicated absolute directory, for example your repository's `data/evidence/demo`. Keep the test database URL separate.
4. With the backend and index worker stopped, migrate and load the exercise. The reset replaces **all app accounts, sessions, workspaces, and cases in the named demo database**. The setup command and every later reset are identical.

   **Linux**

   ```bash
   backend/.venv/bin/python -m alembic -c backend/alembic.ini upgrade head
   backend/.venv/bin/python -m app.demo_reset --reset institutional_memory_demo
   ```

   **Windows PowerShell**

   ```powershell
   .\backend\.venv\Scripts\python.exe -m alembic -c backend/alembic.ini upgrade head
   .\backend\.venv\Scripts\python.exe -m app.demo_reset --reset institutional_memory_demo
   ```

5. [Start the app](TEAM_SETUP.md#3-run-the-backend). Sign in at [the local app](http://127.0.0.1:5173) with the role you are playing. After a reset, sign in again and reopen records from the workspace menu because record and passage links from the previous run are stale. Reset removes uploads from the workspace. To reclaim disk space from unreferenced originals older than 24 hours, use the [evidence maintenance command](DATABASE_MIGRATIONS.md#evidence-storage-and-upgrade) against the dedicated demo storage.

If switching from an earlier installation, keep a local copy of the previous database and evidence settings so you can reopen that installation. Use the exercise accounts only on a private local instance.

## People and assignments

Each account uses the local exercise password `Weligama-Demo-2026!`. Allow about 45 minutes for the core case and 20 minutes for the second round.

| Sign-in email | Workspace role | Assignment |
| --- | --- | --- |
| `anushka@ime-demo.example` | Owner | Check the original approval and sign off the team's revised venue plan. |
| `fazna@ime-demo.example` | Admin | Verify access, review the cited finding, and inspect the existing signboard decision history. |
| `kasun@ime-demo.example` | Member | Check attendance evidence, match the incident, and save the review draft. |
| `meena@ime-demo.example` | Member | Check the gate report and partner handover and upload the follow-up material. |
| `dilani@ime-demo.example` | Viewer | Audit the evidence and versions, then explain the decision during handover. |

Meena and Anushka also have access to **Matara Partner Handover**, a separate workspace. Each person can work in a separate browser profile on a shared machine. A solo facilitator can sign out and switch roles between steps.

## Round 1 · Reconstruct and revise the relocation decision

1. **Anushka · Establish the baseline.** Open **Weligama Learning Centre Network → Decisions** and open **WLG-01 · Relocate Saturday classes when the lane floods**. Select **Why does this decision exist?** and open the committee minutes citation. The initial version should show the 7:30 a.m. SMS plan, the phone coverage assumption, and a review after the first relocation. Copy the approved version's address from the browser for Dilani. In the register, filter by asset `WLG-HALL-01` to see the due decision on its own.
2. **Kasun · Verify attendance and match the incident.** In **Documents**, open `relocation-attendance.csv`, search for `WLG-HALL-01`, and compare a passage with **Download original**. Confirm that 14 of 20 households attended, four reported arriving at the original gate, and two were absent for unknown reasons. Open **Incidents → Families missed the Saturday change of venue**, check both evidence citations and use **Choose a decision to review**. The asset ID should lead to WLG-01.
3. **Meena · Check the liaison evidence.** Open **Gate volunteer follow-up** and establish what the team knows about the timing, shared phones, and the request for a Tamil notice. In **Matara Partner Handover**, inspect the opening checklist for the partner hall. Tell the team what to confirm with the opening volunteer. Keep any shared summary free of personal contact details.
4. **Fazna · Check access and review a finding.** Open **Sending the SMS did not confirm receipt** from **Overview → Needs attention**. Verify its citations and mark it reviewed. Ask Dilani to open [the partner workspace](http://127.0.0.1:5173/workspaces/org-matara-handover) and confirm access is denied. To exercise membership changes, Anushka can add Dilani there as a viewer, ask her to refresh access and open the checklist, then remove her access and have her refresh again.
5. **Kasun · Save the review.** From the incident's match to WLG-01, choose **Review from this incident**. Keep the original minutes and add the attendance and gate passages. Draft revised fields. For example, keep the SMS deadline, post Sinhala and Tamil directions at the usual gate, call opted-in households through the volunteer contact tree, and confirm the alternate hall is open. Record the unresolved gap in notification coverage. Set the effective date to **13 June 2026**, set the next review date to **4 July 2026**, and save the draft.
6. **Anushka · Record the outcome.** Reopen the draft, check the citations and dates, select the revision outcome, and record why the original assumption changed. Confirm WLG-01 now has a second approved version and the review links back to the incident. The review history should still show who approved version 1 and the original rationale.
7. **Dilani · Give the handover.** While signed in as a viewer, use **Ask Memory** with `WLG-HALL-01`. Open a document passage, an approved decision citation, and the incident. Open Anushka's earlier link and compare the SMS-only version with the approved revision. Explain why the plan changed and identify one unknown. Confirm the viewer can read and download evidence while editing actions are unavailable.
8. **Fazna · Check a completed example.** Open **WLG-02 · Use reusable signs for relocated classes**. Compare the temporary paper sign approval with the reusable board revision. The trial checked legibility and left attendance impact unresolved.

## Round 2 · Add evidence and decide again

1. **Meena** uploads [the July gate report](demo/july-gate-report.txt) and [the July relocation tally](demo/july-relocation-tally.tsv) to Weligama. Verify both are ready for search. Upload one again to check that intake identifies the existing copy.
2. **Kasun** logs **July relocation follow-up** for **4 July 2026, 09:30 Sri Lanka time**, with asset `WLG-HALL-01`. Attach both July sources. Record 18 of 20 households attending, one arrival at the old gate, and one unknown absence.
3. **Fazna** uses **Find matches**, opens a new review from the July incident, and records either **Reaffirm** to keep the trial in place or **Defer** pending more observations. Cite the July evidence in the review. Explain why one improved count does not identify which notification method reached families.
4. **Dilani** checks the outcome and its citations. **Meena** saves a cited finding proposing one measure for the next session, such as the aggregate number of households with acknowledged notifications. To check citation durability, Fazna archives the July tally, reopens it through an existing citation, and restores it from **Documents → Archived**.

The exercise is complete when another participant can find the current decision, its earlier rationale, the incidents, and the cited records. A future round can introduce a change of venue, a new notification gap, or a new aggregate tally. Keep the location's asset identifier consistent so the next facilitator can find related records. For optional Gemini comparison and Ask Memory preview, use the [runbook](TEAM_SETUP.md#optional-gemini-comparison-and-ask-memory) with this fictional evidence and a configured provider.

To practice closeout, open a review for WLG-02 and simulate the end of the signboard trial. Choose **Expire decision** with a reason, archive it, find it under **Archived only**, and restore it. The approved versions and archive events should still appear.
