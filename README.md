# Workflow Writer

A Chrome / Edge extension for building workflow JSON for autonomous mobile robots by clicking, not typing.
You set toggles and fields on the left, and the right side shows the workflow code, ready to copy into the system's database editor.

It covers the simple and medium parts of the workflow definition language, not all of it.

## Install (Chrome or Edge)

1. Download this repository (Code → Download ZIP) and unpack it, or clone it.
2. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
3. Allow unpacked extensions with the switch at the top of that page.
4. Click **Load unpacked** and select the folder that holds `manifest.json`.
5. Pin the extension and click its icon. The editor opens in a tab.

## What you can build

| Area | Supported |
|---|---|
| Workflow | id, name, status (enabled / 99) |
| Variables (HMI) | `@NAME;Description;type` with type station or stationarea |
| Special variables | `@SERIALNUMBER`, `@ORDERID`, `@BARCODE`, `@REQUEST`, `@RESPONSE.body` suggested in value fields |
| Order | priority, repeat, concurrency, unique (on / off), recipient (this vehicle, serial numbers, collectives), start and create conditions, order events |
| Actions | pickup, drop, drive, drive_over, charge, wait (time) |
| Action options | target, ignore_barrier, request, action_skip, action_skip2, max_speed, retry, max_retries, events, barcode, comment |
| Targets | stations, station areas, station or area (`stationorarea`, optional `sort: sequential`), an HMI variable, `@BARCODE`, or an expression such as `@REQUEST`. A single station / area / collective is written as a plain value, several as a list |
| Conditions | battery level (<, <=, >, >=, =, !, between — written as e.g. ">=50"), occupied, toggle on / off, IO signals, and/or |
| IO signals | IO name, then input signal numbers or state names, each set to True / False. Inputs are written as 1 / 0, states as true / false |
| Order events | order_created, order_started, order_done, order_canceled |
| Action events | action_started, action_done, no_station_left, station_empty, station_occupied, carrier_empty, max_retries, no_barcode |
| Event reactions | methods (action_skip, action_done, action_skip2, action_done2, order_cancel, order_done, plus action_gotoXX in action events only), notification, toggle on/off, start workflow, webservice request, IO request |
| Request | uri, GET/POST, headers, data (key/value or raw JSON), timeout (starts at 2000 ms), interval (starts at 1000 ms), json, surrogate (False / True / Text / Station). The "post" body switch in the code toolbar writes the body as `post` for older system versions. The raw body works like Postman: the outer `{ }` may be left out, trailing commas are ignored, and Beautify formats it |
| Barcode | pickup: light, crop, type. Other actions: process into `@BARCODE` with an optional type filter |

Explanations are in the (i) icons. Hover over one, or focus it with Tab, to read the tip.

The **Checks** panel under the code flags common mistakes. Examples:

- a workflow id that isn't a whole number
- a different number of pickups and drops
- a `max_retries` event without `max_retries`
- an event or method used in the wrong place
- an `action_goto` without a target

## Other features

- **Collection check**: paste a whole collection and every workflow is checked, including the links between them (started workflows, variables passed). "Copy report" copies the result.
- **Undo / Redo** (top bar, Ctrl+Z / Ctrl+Y outside text fields) for every change, including New, Paste and Open.
- **Paste** (top bar or New): paste a workflow you wrote yourself and continue in the form; the open one is saved to the Library first if it has unsaved changes. Anything not recognised is kept as JSON, and a short report lists what was read.
- **Templates** (New): pickup → drop via the HMI, fixed stations, barcode → WMS, notify the WMS when done, drive tour, charge when the battery is low.
- **Library with folders** (e.g. one per customer or site): Save (Ctrl+S) keeps workflows in the browser, in the folder of the workflow; ids may repeat between folders. Folders can be created, renamed and deleted; workflows can be moved, duplicated, deleted and searched. Export library / Import library moves everything between PCs or colleagues.
- **Import a collection**: paste a whole workflow collection (or choose a file) and it is split into separate workflows in a folder. Workflows with the same id can be replaced.
- **Export a folder**: Copy collection / Download writes the ticked workflows of a folder as one collection; untick the ones to leave out.
- **Simple view**: the Detailed / Simple switch above the form shows a short, colour-coded read-out of what the workflow does: targets, events, IO signals and requests, with arrows for the jumps between actions. Click an action to edit it.
- Workflows saved with an older version are re-read when opened, so parts kept as JSON that are recognised now open in boxes.
- **Coloured sections**: Workflow, Order, Variables and Actions each have their own colour; the header stays visible while scrolling. Fold all / Unfold all above the form.
- **Output**: full object `{ "17": {…} }` or a fragment `"17": {…}` for pasting into an existing list. "Steps of 10" numbers actions 0, 10, 20 … `action_gotoXX` still uses the list position.
- **Actions** can be reordered by dragging their header (mouse or touch), or with the arrows.
- **Variables found automatically**: any `@NAME` written in a request, notification or other field is listed under Variables, with where it is used.
- **Mapping entries needed**: every `@MAPPING;group;key` lookup is listed under Variables with the mapping entry it needs and what the value is used for. "Copy list" copies it as text.
- **No duplicate keys**: an event or a condition type can be used only once per list, and duplicate header, data or IO keys are outlined in red.
- **Code view**: indent guides, fold arrows, and hovering highlights the object, its brackets and its guide.
- **Light and dark mode**: the sun / moon button in the top bar, or System / Light / Dark in Settings.
- **Network scan**: which devices in an IP range (Start IP / End IP) are online (connection tries to ports 80 / 443, packets and wait time can be set).
- **Tabs**: several workflows open at once, each in its own tab with its own changes and undo. Closing a tab or the window with unsaved changes asks first.
- The open tabs are kept automatically. Drafts and library items from older versions are converted when opened.

## Notes on the workflow language

- `action_gotoXX` counts positions in the action list, not action ids. The tool picks the action from a dropdown and computes the number for you.
- Event placement: the `order_*` events belong to orders only, the other events to an action. For example, `action_done` is only allowed in actions, `max_retries` needs `max_retries` set on the action, and `order_retain` / `order_interrupt` are only allowed in `action_started`.
- One event is spelled `station_emtpy` in some documentation; this tool writes `station_empty`.

## Updates

The extension checks this repository for new versions. Open **Settings** (gear icon) → **Updates**:

1. The repository is already filled in. Nothing needs to be entered.
2. Optionally turn on **Check for updates when the app opens**. A banner then appears when a newer version exists.
3. **Check now** compares the installed version with this repository (the latest GitHub release if there is one, otherwise the `version` in `manifest.json`).
4. If a newer version exists, download it, copy its files over your extension folder and press **Reload extension**. Your library, open tabs and settings are kept.

An extension cannot replace its own files, so this last step stays manual.

## Versioning

The version lives in `manifest.json` (and `package.json`) and is shown next to the app name. See [CHANGELOG.md](CHANGELOG.md).

## Project layout

```
manifest.json          Extension manifest (MV3)
background.js          Opens / focuses the editor tab on icon click
app.html               The editor page
css/app.css            Theme, light and dark
js/boot/theme-boot.js  Applies the theme before the page paints
js/core/               Logic without DOM (also used by the Node tests)
  registry.js          All choices (actions, events, rules, attributes …) + hooks for extensions
  schema.js            The core vocabulary
  json.js              Value and lenient-JSON helpers
  model.js             Editor state factories + migration of older saves
  generator.js         State → workflow JSON + checks
  templates.js         Starting templates
  importer.js          Pasted workflow JSON → editor state
  summary.js           Workflow JSON → short sentences (simple view)
  collection.js        Folder ⇄ whole collection (split on import, build on export)
  updater.js           Update check against a public GitHub repository
js/ui/                 The form
js/app/                The page shell (start-up, code pane, library, paste, settings, storage)
tests/                 Node tests
```

## Development

No build step. Edit the files and click reload on the extension card. `app.html` also opens directly as a file for quick checks, using localStorage instead of extension storage.

```
npm test
```

Every choice the editor offers is an entry in the registry (`js/core/registry.js`). To add one, register it in `js/core/schema.js`. The form and the generator pick it up from there.

## License

[MIT](LICENSE)
