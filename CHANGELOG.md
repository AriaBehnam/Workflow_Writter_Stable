# Changelog

## 3.0.0

Version 3: several workflows open at once in tabs, and a network scan.

- **Network scan**: the range has two boxes, **Start IP** and **End IP**. The end can be a whole address (192.168.1.254) or only its last part (254). With the end box empty, the start box still takes a range, a subnet (192.168.1.0/24), 192.168.1.* or several separated by commas.
- Also in version 3 (see 2.9.0 and 2.10.0 below): workflow tabs with their own changes and undo, a warning before closing a tab or the window with unsaved changes, open tabs kept between sessions, and the network scan with settable packets, wait time and ports.

## 2.10.0

- **Network scan** (network button in the top bar): enter an IP range (192.168.1.1-254, 192.168.1.10 - 192.168.1.50, 192.168.1.0/24, 192.168.1.* or several separated by commas, up to 4096 addresses) and it lists the devices that are online, with how many packets they answered and the time. Packets (default 1) and wait time (default 1 s) can be set; many addresses are tried at the same time, so a whole /24 takes about as long as the wait time.
- Browsers cannot send real pings, so each packet is a connection try to ports 80 and 443 (can be changed). Any answer counts, also "port closed": the device is there. A device that ignores these ports completely shows as offline. Web pages found can be opened; "Copy online" copies the list.
- The first scan asks Chrome once for permission to read data on all websites: the scan uses it only to see why a connection failed (device there or not).

## 2.9.0

- **Workflow tabs**: every workflow you open (New, Paste, from the Library) gets its own tab under the top bar. Click a tab to switch; each one keeps its own changes, undo steps and scroll position. A workflow that is already open is shown instead of opened twice, and an untouched new workflow is replaced by the next one you open. Nothing is saved to the Library on the way any more.
- Tabs with changes that are not saved have a dot. Closing such a tab asks first: **Save and close**, **Close without saving** or **Cancel**. Closing or reloading the window while something is not saved asks too.
- The open tabs, with their unsaved changes, are kept on this computer and come back the next time the app opens.

## 2.4.1

- Updates are checked against the public repository AriaBehnam/Workflow_Writter_Stable by default; nothing needs to be entered in Settings.

## 2.1.0

- Simple view and checks: time and schedule conditions show their times and days ("time 07:00–10:32 on Mon, Tue").
- Library: the file buttons are now "Export library / Import library"; folders can show extra tabs from packs.

## 2.0.0

- Version 2. The app may keep more data in the browser (unlimited storage).
- Library: folders and collection import can be used by other parts of the app.

## 1.11.0

- Workflows saved with an older version are re-read when opened: parts that were kept as JSON and are recognised now (e.g. AGILOX IO reactions in the Nemera / GSI workflows) open in boxes again. Save keeps the update.
- "AGILOX IO request" is now a standard reaction for events (outputs, commands, or a text such as `{ "LOGiN Automation PLC": "@MAPPING;…" }`).
- Simple view:
  - arrows in the margin show the jumps between actions ("go to action #N"): solid blue forward, dashed purple back; overlapping jumps get their own lane
  - it shows the main information only: targets, events and their reactions (AGILOX IO, requests with their endpoint, started workflows), wait time, and that a wait has a condition, without the rules
  - action types use the same colours as the form
- Every action type has its own colour and icon. Colours and icons are part of the vocabulary.

## 1.10.0

- Library with customer folders (e.g. P&G, Silgan): New folder, rename, delete (its workflows move to General), move a workflow to another folder, search by name or #id. Workflow ids may repeat in different folders. Save stores the open workflow in its folder (a note appears when the id is already used there); new workflows go into the folder chosen last; the breadcrumb shows the folder.
- Import collection: paste the whole workflow page from the solution (or choose a file) and it is split into one workflow per id in the chosen folder (or a new one). "Replace workflows with the same id" updates earlier imports. Paste also offers "Save all to a folder…" for a pasted collection.
- Folder export: "Copy collection" or Download writes the ticked workflows of the folder as one collection to paste into the solution; untick workflows to leave them out. Same ids and workflows with checks are reported.
- Simple view (Detailed / Simple switch above the form, remembered): a short read-out of the workflow — who runs it, start conditions, order events, variables and each action with its target, conditions, requests and events ("Pickup from area @SOURCE", "request → POST @MAPPING;IPs;LOGIN (feedback_type=pickup_done)"). Colour coded: action types (pickup green, drop red, drive blue, wait purple, charge yellow), event kinds, variables, URLs, GET / POST and NOT. Click an action to edit it.
- Each form section has its own colour (Workflow blue, Order purple, Variables green, Actions orange) with a coloured bar and header; the header stays at the top while its section scrolls. "Fold all / Unfold all" above the form.
- Paste recognises more real workflows: `"start": { "condition": { … } }` (also create) is read as rules and written back wrapped; AGILOX IO given as text in conditions and IO requests, also per IO name (`{ "LOGiN Automation PLC": "@MAPPING;…" }`), with a new "Text / @MAPPING" mode.
- Library: "Export all / Import" are now "Backup / Restore backup" and include the folders.

## 1.9.0

- Paste handles real collections: pasting several workflows shows a check of the whole collection (problems and notes per workflow, links between workflows such as "starts workflow 102 and passes @serial") with "Copy report", then you pick one to edit.
- Workflows come back unchanged after paste → edit → copy:
  - a target on any action (e.g. a wait with a target); a pickup / drop without one is flagged
  - wait time only when written (a wait on a condition or trigger keeps no time)
  - numbers or variables in priority, repeat, concurrency, max_speed, retry, max_retries and wait time (e.g. "@PRIORITY")
  - requests without "method" stay without; "data" and "post" can be mixed per request
  - events with several reactions (e.g. a request and a workflow) are edited as separate reactions
  - AGILOX IO requests given as a text (e.g. a @MAPPING lookup)
  - recipient written as {"0": {…}} (manual 10.11.4)
- New checks: "station" written directly in an action instead of in "target", missing "status", action_goto that counts keys instead of positions, workflows with the same name.
- The pickup / drop check only warns when there are more pickups than drops (drop-only and fallback drops are normal; barcode calibration is skipped).

## 1.8.0

- Undo / Redo buttons in the top bar (Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z outside text fields) for every change, including New, Paste and opening from the Library. Quick typing counts as one step; folding cards does not count.
- Paste now opens the pasted workflow as a new one. The workflow that was open is saved to the Library first when it has unsaved changes (also for New and Open), so nothing is overwritten.
- The New dialog has "Paste a workflow…" at the top.

## 1.7.3

- HMI variable targets: new "Write as" choice (from type / station / stationarea / stationorarea), e.g. "stationorarea": "@TARGET;Target;station". The variable type still decides what the operator picks on the HMI. Pasted workflows keep the key.

## 1.7.2

- Target type "Stations & areas" is now called "Station or area" (it writes "stationorarea").

## 1.7.1

- Library: a Duplicate button next to Delete saves a copy right below the original, named "… (copy)" (same workflow id; change it before using the copy).

## 1.7.0

- Paste: paste a workflow you wrote yourself ({"17": {…}}, "17": {…}, or a whole collection to pick from) and continue editing it in the form. Conditions, events, requests, targets, HMI variables, action_goto and "post" bodies are recognised; anything else is kept as JSON and written back unchanged. A short report lists what was read and what changed (e.g. renumbered actions).

## 1.6.0

- Mapping: every @MAPPING;group;key lookup is listed under Variables as "Mapping entries needed": the group, the key (or "one entry per vehicle serial number / barcode / …" when the key is a variable), what the value is used for (URL, toggle name, target, value sent in the request …) and where it is used. "Copy list" copies it as text.

## 1.5.1

- Comparison dropdowns show exactly what is written into the workflow: <, <=, >, >=, =, ! (e.g. ">=50").
- Text fields with variable suggestions no longer show a dropdown arrow; suggestions still appear while typing.

## 1.5.0

- New "post" body switch in the code toolbar: writes request bodies as "post" for older AGILOX versions instead of "data". The choice is remembered for new workflows.
- Surrogate is part of every request: False / True / Text / Station.
- Download is a compact icon button so the code toolbar fits on one row.
- Variables: "Used in the workflow" also lists the special variables in use (@ORDERID, @SERIALNUMBER, @ORDER.serialnumber, @CURRENT_STATION …), except @MAPPING and @BARCODE.

## 1.4.0

- Less code to write: structured values get their own boxes instead of JSON (fields, time spans and days, schedules, station lists, AGILOX IO outputs / commands, coordinates, key / value lists).
- Variables typed into fields (requests, notifications …) are listed automatically under Variables, with where they are used and an "Add to variables" button. A declared variable written in a field counts as used.
- Requests: Timeout and Interval start at 2000 ms and 1000 ms.
- Actions are moved by dragging their header (or the ⋮⋮ handle) with the mouse or by touch; the list scrolls at the edge.
- Fixed: rule rows such as "Battery level < 30 %" stay on one line.
- Checks: a pickup or drop behind "Skip if…" is a fallback and no longer counts as a pickup / drop mismatch.

## 1.3.1

- Fixed: the Close buttons of Settings, Library and Templates work again.

## 1.3.0

- Code reorganised into small modules: `js/core` (logic, no DOM), `js/ui` (form), `js/app` (page shell).
- Every choice now comes from one registry, so new options are added in one place.
- Form and generator handle generic typed values (numbers, lists, JSON, nested conditions, requests) and extra attributes per object.

## 1.2.1

- Code colors: keys black, string values green, numbers red, true / false orange, @VARIABLES highlighted in orange. Dark mode uses lighter versions of the same colors.

## 1.2.0

- Requests: new interval option.
- Raw request body works like Postman: Beautify button, Valid / Invalid JSON badge, Tab indents, outer { } optional, trailing commas ignored.
- No duplicate keys: an event or condition type can be added only once; duplicate header, data, IO and variable names are outlined in red and reported in Checks.
- New target "Stations & areas" (stationorarea) with optional "Keep this order" (sort: sequential).
- A single station, area, serial number or collective is written as a plain value instead of a one-item list.
- Removed the default value from HMI variables.
- The drop variable created for you is now @DESTINATION (Drop destination).
- Order: new concurrency option.
- Code view: database-editor colors (variables keep their own color), indent guides, fold arrows, and hover highlighting of the object and its brackets.
- Actions can be dragged to a new position.
- Variables section moved below Order; section info icons sit next to the title.

## 1.1.0

- Explanations moved from text under fields into (i) info icons with tooltips.
- Removed the cancel countdown and the order id.
- Unique is now a simple on/off toggle.
- AGILOX IO: enter input signal numbers or state names and pick True / False for each.
- Removed the NOT switch from conditions. Older saves are converted so their meaning stays the same.
- Events follow chapter 10.5: order events (created, started, done, canceled) only on the order, action events only on actions, and no action_goto in order events.
- HMI variables are limited to station and station area.
- Fixed: clicking a toggle in an action no longer shifts the page and shows a gray band.
- Light and dark mode: a top-bar switch, plus System / Light / Dark in Settings.
- New Settings page with update checks against a public GitHub repository (release or manifest.json), a "Check for updates when the app opens" option, and Reload extension.
- New check: warns when the number of pickups and drops differs.
- Version shown next to the app name.

## 1.0.0

- First version: Jira-style editor with the workflow JSON on the right, templates, library, and checks.
