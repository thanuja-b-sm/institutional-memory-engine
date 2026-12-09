# UI and UX rulebook

## Design for work

Organize workspace screens around actions a person came to complete. Give each view one primary action or one clear decision. Place supporting actions beside the item they affect. Use an inline view for routine work and reserve confirmation dialogs for actions that need a decision before the person can continue.

Use the Documents library as the reference for finding, adding, and inspecting evidence. Keep the library as one list with a search field and archive filter. Open intake and source details as focused views. Show provenance in search and citations where people need it to verify a claim.

## Visual language

Use the workspace theme in `frontend/src/index.css` for color, typography, surfaces, controls, and focus. A feature view should read as part of the same app when reached from the workspace navigation. Extend shared tokens when a reusable need comes up. Use semantic warning and error colors with text labels.

Use the same workspace frame and scroll container for every signed-in route. Align page titles and full-width record lists to the frame’s left edge. Center the shared Ask Memory and Search column on desktop, and keep their composers and responses the same width. Keep record matching below the Decisions list so both registers use the same width as Documents. Reserve scrollbar space as content grows.

Place back navigation above the title, page actions at the trailing edge of the title row, and filters above the records they affect. On narrow screens, stack actions immediately beneath the title. Put save and cancel at the end of an editing task. Use an icon and a plain label for repeated actions, and apply the same treatment for destructive actions wherever they appear.

Use shared buttons, inputs, links, and feedback patterns. Give each control an accessible name, a visible focus state, and a useful disabled or busy state where applicable. Keep text at WCAG AA contrast and honor reduced-motion preferences. Use status announcements for asynchronous operations.

## Overview

Lead with records that need attention. Each item names its review or processing state and opens the relevant detail. Keep decision review loading and recovery within its group. Place recent active records and access to all saved findings below the queue. Show an all-caught-up state after the queue has loaded. Render older records with an unavailable-date label when their imported date cannot be parsed.

## Intake, feedback, and recovery

Show the server's effective format and size policy before submission. Keep the user's input when a request fails. Put each problem and recovery action beside the affected input. Display transfer progress only when measured. When transfer ends, explain what the app is doing next.

Acknowledge success with the destination the user can open. Explain duplicates with a link to the existing source, and make an archived result's restore action available from its detail. Distinguish first use, no matches, an unavailable record, and a request failure.

## Change review

Verify the normal task and recovery paths on desktop and a narrow mobile viewport. Include keyboard navigation, focus after changing views, long filenames, and mixed outcomes. Update this rulebook when a new reusable pattern earns a place in the product.


## Ask Memory and evidence previews

Use a shared, one-to-six-line composer with the lookup action and source scope in its toolbar. Enter runs an eligible lookup, Shift+Enter adds a line, and typing with an input method can finish before submission. Keep document selection in a searchable dialog so the list leaves space for the question and response.

Show the submitted question above its response. Lead each evidence row with a title and locator, then an excerpt users can expand. Keep the evidence selection control separate from the citation link. Keep the search available when Gemini is disabled or fails. The send action follows a preview that shows the exact question, model, and excerpts. Use record titles and locators for citation links. When users return from a citation, restore the results, scroll position, and link focus.
