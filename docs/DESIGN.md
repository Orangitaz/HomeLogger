# HomeLogger design system (1.8)

One stylesheet in `public/index.html`, no build step. Everything is driven by CSS variables on `:root`.

## Tokens
- **Colour:** `--bg --card --card2 --line --tx --mut` (surfaces and text), `--acc` (brand green, fills/buttons only), `--on-acc` (text on it), and *readable text variants* `--acc-t --link --warn-t --bad-t`. Use the `-t` variants for coloured **text**; `--acc/--warn/--bad` are for fills, borders and dots. `tests/shell.test.js` checks every text token against every surface at ≥ 4.5:1 (WCAG AA) in both themes.
- **Themes:** `dark` (default), `light`, `system` (follows the device). Stored in `localStorage` key `hl-theme`; `applyTheme()` also updates the browser theme-colour.
- **Spacing / radius / shadow:** `--s1…--s5` (4–24 px), `--r` 16 px, `--r-s` 12 px, `--shadow`.
- **Type:** system font stack, 16 px body, 20 px page title, 15 px uppercase section labels.
- **Focus & motion:** a visible 2 px focus ring on every control; animations are off for people who ask for reduced motion.

## Layout
| Width | Navigation |
|---|---|
| < 760 px (phone) | bottom bar with the five destinations (Dashboard · My Home · Maintenance · Records · More); a search button in the header opens the search box |
| 760–1099 px (tablet) | slim icon sidebar, top search box, breadcrumbs |
| ≥ 1100 px (desktop) | full sidebar with labels, top search box, breadcrumbs |

## Navigation model
- `SECTIONS` (in `index.html`) holds the **five destinations** and drives the sidebar, the bottom bar and the breadcrumbs. Every route maps to one destination through `SECTION_OF`; `PARENT_OF` adds a list screen as a middle breadcrumb (e.g. Appliances & Systems before an appliance). Screens that used to be top-level (Appliances & Systems, Projects, Inventory, Documents, Expenses, Contacts, Reports, Settings) keep their routes.
- `public/records.js` holds the Records and More hubs and the sub-navigation strip (`SUBNAV`) shown inside My Home (Places · Appliances & Systems) and Records (Overview · Documents · Inventory · Projects · Expenses · Contacts · Home info · Reports). `public/icons.js` is the inline SVG icon set (`ico(name)`); other screens still use emoji until the visual-polish phase.
- Every screen has an address: `#/<screen>` or `#/<screen>/<id>`. Back/Forward, reload, bookmarks and shared links work. Unknown or broken addresses fall back to the Dashboard.
- Global search (`searchAll`) covers areas, equipment, tasks, history, projects, inventory, documents and home info. Press `/` to focus it on wide screens; ↑ ↓ Enter to open a result.

- Equipment profiles use the tab strip pattern (`.subnav` with `data-eqtab`); tabs only appear when they have content or an Add action (Expenses only when costs exist).

## Components (existing class names)
`.card .row .pill(.ok/.warn/.bad) .chip .btn(.sec/.bad/.sm) .banner .kv .empty .sheet .fab .tabs .grid`.

## Places and the Dashboard (2.0)
- Places (`locations`) form a tree: building › floor › room, plus outdoor. Helpers in `public/locations.js` (`locWithin`, `itemsAt`, `locStats`) are loop-safe. Anything in `LOC_TYPES` can carry `locationIds`.
- Dashboard widgets live in `public/dashboard.js` (`DASH_WIDGETS`). A widget returns `''` when it has no data. Rule: **no placeholder numbers** — every figure comes from the user's records.

## Universal Add and labels (2.1)
- `addContext()` (public/add.js) reads the current screen; `ctxBody()` fills `locationIds`, `areaId`, `projectId`, `applianceId` on anything created (only when the form left them empty). Per-screen floating buttons are hidden; one global button/“＋ Add” opens the Add sheet.
- Labels (`public/equipment.js`) encode `<server>/#/equipment/<id>` or `#/location/<id>`; in the phone app without a server address they encode `homelogger://…`, which the in-app scanner understands (`openFromCode`).

## Maintenance (2.12)
Filters are Needs attention (overdue + next 14 days), Overdue, Due soon, Upcoming (later than 14 days), Completed, All, Snoozed; each shows a count. Completed is the history list (`S.records`) grouped by month, with "Recurring tasks only" as a narrower view. The task page's Reminder row is computed from the same lead-time settings the reminder engine uses. The Done form previews `HLSchedule.advance` and may attach a receipt (`uploadDoc` with the new record's id, the task's appliance and places).

## Records hub and deep links (2.13)
`document` and `belonging` are routes that render the list screen and open the detail sheet on top (`openDeep` in `records.js`). Lists in `DEEP_FROM` navigate to them; sheets opened from other screens (a photo on an appliance page, say) still open in place. Closing the sheet goes Back, or to the list when there is no history. `#/report/<kind>` selects a report (`REPORTS` keys). The hub's Needs attention rows use `data-gov` (a JSON view object) and the same filters as the lists.

## Accessibility layer (2.14)
`public/a11y.js` runs a MutationObserver over the page, so every screen and sheet gets: label-to-field association (`label` followed by its field gets `for`/`id`; chip groups become labelled groups), names for unnamed fields and icon-only buttons, `role=button` and `tabindex=0` on rows and chips that carry a `data-*` hook, Enter/Space activation, and dialog semantics for `.sheet` (aria-modal, labelled by its heading, focus in, Tab trap, Escape, focus restored). New screens need no extra work, but a field with no label, placeholder or `aria-label` still needs one. `tests/a11y.test.js` checks every screen.

## Place icons and unsaved forms (3.0, icons reverted to emoji in 3.0.1)
Navigation and the place picker use colorful emoji again (`PLACE_EMOJI` in `locations.js`). `icons.js` still holds the line icons, used only to draw an `ic:<name>` value that a 3.0 place may carry; `iconHtml(value)` draws `ic:<name>` as an inline SVG and shows anything else as escaped text. Use `locIconHtml(place)` in HTML and `locIcon(place)` (always text) where only text fits, such as search results. `a11y.js` guards closing a sheet that has named fields the person edited (`hlCloseSheet`): Escape, tapping outside, and the Android Back button go through it, while Save and Cancel close directly.
