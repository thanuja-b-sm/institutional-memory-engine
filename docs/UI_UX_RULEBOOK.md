# UI and UX rulebook

## Design for work

Organize workspace screens around actions a person came to complete. Give each view one primary action or one clear decision. Place supporting actions beside the item they affect. Use an inline view for routine work and reserve confirmation dialogs for actions that need a decision before the person can continue.

Use the Documents library as the reference for finding, adding, and inspecting evidence. Keep the library as one list with a search field and archive filter. Open intake and source details as focused views. Show provenance in search and citations where people need it to verify a claim.

## Visual language

Use the workspace theme in `frontend/src/index.css` for color, typography, surfaces, controls, and focus. A feature view should read as part of the same app when reached from the workspace navigation. Extend shared tokens when a reusable need comes up. Use semantic warning and error colors with text labels.

Center focused views within the workspace content area. Give the back link, title, mode switcher, inputs, queue, and primary action a common content width. Keep desktop gutters even and let the layout reflow on narrow viewports. Keep controls comfortable on touch.

Use shared buttons, inputs, links, and feedback patterns. Give each control an accessible name, a visible focus state, and a useful disabled or busy state where applicable. Keep text at WCAG AA contrast and honor reduced-motion preferences. Use status announcements for asynchronous operations.

## Intake, feedback, and recovery

Show the server's effective format and size policy before submission. Keep the user's input when a request fails. Put each problem and recovery action beside the affected input. Display transfer progress only when measured. When transfer ends, explain what the app is doing next.

Acknowledge success with the destination the user can open. Explain duplicates with a link to the existing source, and make an archived result's restore action available from its detail. Distinguish first use, no matches, an unavailable record, and a request failure.

## Change review

Verify the normal task and recovery paths on desktop and a narrow mobile viewport. Include keyboard navigation, focus after changing views, long filenames, and mixed outcomes. Update this rulebook when a new reusable pattern earns a place in the product.


## Ask Memory and evidence previews

Display the submitted question and applied scope alongside results. Keep the search available when Gemini is disabled or fails. The send action follows a preview that shows the exact question, model, and excerpts. Use record titles and locators for citation links. When users return from a citation, restore the results, scroll position, and link focus.
