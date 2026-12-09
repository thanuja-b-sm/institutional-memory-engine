"""Fictional Weligama learning-centre exercise and its starting evidence."""

from datetime import date, datetime
from textwrap import dedent

from app.schemas.decision import DecisionFields, Identifier

MAIN = "org-weligama-learning"
PARTNER = "org-matara-handover"
WORKSPACES = {
    MAIN: ("Weligama Learning Centre Network", "weligama-learning"),
    PARTNER: ("Matara Partner Handover", "matara-handover"),
}
PASSWORD = "Weligama-Demo-2026!"
PEOPLE = {
    "anushka": ("Anushka Perera", {MAIN: "owner", PARTNER: "owner"}),
    "fazna": ("Fazna Nazeer", {MAIN: "admin"}),
    "kasun": ("Kasun Jayasinghe", {MAIN: "member"}),
    "meena": ("Meena Sivarajah", {MAIN: "member", PARTNER: "member"}),
    "dilani": ("Dilani Fernando", {MAIN: "viewer"}),
}

HALL = Identifier(kind="asset", value="WLG-HALL-01")
SIGNBOARD = Identifier(kind="asset", value="WLG-BOARD-02")
HALL_TITLE = "WLG-01 · Relocate Saturday classes when the lane floods"
SIGN_TITLE = "WLG-02 · Use reusable signs for relocated classes"
MISSED_CLASS = "Families missed the Saturday change of venue"
INCIDENT_TIME = datetime.fromisoformat("2026-06-06T08:45:00+05:30")
SIGN_TRIAL_DATE = date(2026, 6, 13)

# The final entry in each tuple is the source text as supplied to ordinary intake.
EVIDENCE = {
    "minutes": (MAIN, "anushka", "Operations", "committee-minutes.txt", "Monsoon planning committee minutes", """
        23 May 2026 — Weligama Learning Centre Network (fictional)
        The team agreed that if the lane floods before Saturday class, activities for WLG-HALL-01
        move to the partner hall. The coordinator sends one bulk SMS by 7:30 a.m. and confirms
        receipt with the volunteer at the alternate venue. The group assumed one current number
        per household was enough. It rejected cancelling every affected class because pupils
        would lose continuity. Recheck the plan after the first relocation.
        The gate volunteer will post a temporary paper sign at WLG-BOARD-02 pending a materials trial.
    """),
    "attendance": (MAIN, "kasun", "Operations", "relocation-attendance.csv", None, """
        date,asset,metric,count
        2026-06-06,WLG-HALL-01,registered households,20
        2026-06-06,WLG-HALL-01,households attending alternate hall,14
        2026-06-06,WLG-HALL-01,households reporting arrival at original gate,4
        2026-06-06,WLG-HALL-01,absences with reason unknown,2
    """),
    "feedback": (MAIN, "meena", "Community liaison", "gate-follow-up.txt", "Gate volunteer follow-up", """
        6 June 2026 — WLG-HALL-01 venue relocation
        The coordinator sent the SMS at 7:18 a.m. Four households reached the original gate by
        8:45 a.m. Two said they shared a phone. One caregiver asked for a Tamil notice at the
        entrance. Volunteers did not establish why the other two absent households stayed away.
        The gate volunteer proposes a Sinhala and Tamil notice plus a contact-tree call to
        households that have opted into calls. Nobody has measured this approach yet.
    """),
    "signs": (MAIN, "fazna", "Community liaison", "noticeboard-trial.txt", "Noticeboard trial and print check", """
        13 June 2026 — WLG-BOARD-02
        The first paper signs curled in rain. Two volunteer readers checked the Sinhala and Tamil
        draft copies in daylight. The team chose a reusable weather-resistant board with arrows
        and both languages. The trial checked legibility, not whether families reached the hall.
        The volunteer should bring the board back inside after each session.
    """),
    "handover": (PARTNER, "meena", "Operations", "partner-hall-checklist.txt", "Partner hall opening checklist", """
        5 June 2026 — Matara partner volunteer handover, fictional
        The opening volunteer checks the entrance and confirms hall access with the Weligama
        coordinator before departure from the usual site. Confirm the opening time again on the
        morning of any relocation. Record completion against WLG-HALL-01 in the partner log.
    """),
}

HALL_PLAN = DecisionFields(
    title=HALL_TITLE,
    rationale="Keep Saturday classes running when flooding makes the usual lane inaccessible.",
    assumptions="A bulk SMS by 7:30 a.m. will reach one current contact per registered household.",
    scope="Saturday sessions affected by flooding at WLG-HALL-01.",
    authority="Learning centre committee, 23 May 2026.",
    effective_date=date(2026, 5, 30),
    review_condition="Review after the first relocation or any report of missed notification.",
    review_date=date(2026, 6, 8),
    identifiers=[HALL],
    alternatives="Cancel relocated classes, or keep the usual venue open only when the lane is passable.",
    owner="Kasun Jayasinghe",
    department="Operations",
    contributors="Community liaison and Saturday volunteers.",
    exclusions="Weekday classes and centres outside the network.",
    expected_outcome="Families can find the alternate hall before class starts.",
)

SIGN_PLAN = DecisionFields(
    title=SIGN_TITLE,
    rationale="Provide directions at the gate using a format volunteers can carry and reuse.",
    assumptions="The gate volunteer can post the change-of-venue notice before class.",
    scope="Temporary notices at the WLG-BOARD-02 gate.",
    authority="Community liaison and centre coordinator.",
    effective_date=date(2026, 5, 30),
    review_condition="Review when a notice becomes unreadable or families report difficulty.",
    identifiers=[SIGNBOARD],
    owner="Meena Sivarajah",
    department="Community liaison",
)


def source_text(value: str) -> bytes:
    return (dedent(value).strip() + "\n").encode("utf-8")
