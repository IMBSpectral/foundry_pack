# Foundry Pack — integration contracts

This is the single source of truth for how the 18 apps read each other. An app may only read
another app through the read API names listed here, and must answer its own names exactly as listed.

## Conventions (all apps)

- **Read API v1:** `GET <API_URL>?action=read&v=1&name=<name>[&params]`.
  - Headers: `x-api-key: <READ_API_KEY>` and `apikey: <anon key>`.
  - Kit apps answer `{v:1, module, name, data}`.
  - Only approved or confirmed records are served.
- **EC2:** `GET <API_URL>?action=ec2`, header `x-api-key: <EC2_API_KEY>`. The answer:
  ```
  {asOf, kpis: [{label, value, unit?, target?, tone?, hint?}], alerts: [{text, level}], facts}
  ```
- **Links:** a link to another app is three server secrets: `<PREFIX>_URL` (its `API_URL`),
  `<PREFIX>_READ_KEY` and `<PREFIX>_ANON_KEY`. Every link is optional. An app must work without its
  links and show "not connected", never a wrong 0.
- **Dates:**
  - `date` is the production date, `YYYY-MM-DD`.
  - The production day starts at setting `day_start_hour` (default 7) in plant time, which is
    setting `tz` in minutes (default 330).
  - Range reads take `from` and `to` (inclusive, at most 92 days unless stated).
- **Identifiers:** created only by their owner, then referenced as text. Part numbers are matched
  case-insensitively after trimming. Never add part numbers up as quantities.
- **Quantities are stage-specific** and never merged:
  - moulds produced (06), moulds poured (10), estimated pieces (10), recovered pieces (11),
    cleaned pieces (12), heat-treated pieces (13), accepted pieces (14), machined pieces (15),
    finished goods (17), dispatched pieces (17).
  - Estimated pieces are always labelled as an estimate.

## The lot flow

```
08 Heat ─┐
03 Pattern (cavities) ─► 10 Pour Record ─► 11 Casting Lot ─► 12 Fettling ─► 13 Treatment Batch ─► 14 Inspection Lot ─► 15 Machining ─► 17 FG Lot ─► Dispatch
06 Moulds ┘
```

- A **Casting Lot** (11) is the unit that moves downstream. It is created from one pour record (one
  heat, one pattern, one part); a pair pattern gives one lot per part.
- Downstream apps (12, 13, 14, 15) record work **against a lot ID**, with pieces in and pieces out.
  A lot can be split: a downstream record may take only part of a lot's pieces. A stage may never
  output more pieces than came in.
- Heat treatment (13) and machining (15) are skipped for parts that don't need them; 02's part
  route says which operations a part needs.
- **Pieces available** to the next stage = pieces out of the previous stage, less pieces already
  taken by later records.
- 14 Quality inspects a lot after its last required processing stage. Accepted pieces can go to
  17 as an FG lot.

## Apps, ports and prefixes

| No | App | Folder | Port | Prefix | Owns (ID format) |
|---|---|---|---|---|---|
| 01 | Customer & Order | `customer-order` | 5201 | CUSTOMER | Customer ID `CU-####`, Order ID `SO-YYYY-####` |
| 02 | Product & Engineering | `product-engineering` | 5183 | PRODUCT | Part number |
| 03 | Pattern & Tooling | `pattern-tooling` | 5184 | PATTERN | Pattern ID, Pair Group ID `PG-<pattern>` |
| 04 | Production Planning | `production-planning` | 5186 | PLANNING | Production Order `PO-YYYY-####`, Plan `PL-<Monday>` |
| 05 | Raw Material & Stores | `stores` | 5205 | STORES | GRN `GRN-YYYY-####` (batch `GRN-YYYY-####-<line>`), Issue `IS-YYYY-####`, Purchase request `PRQ-YYYY-####`, Purchase order `PUR-YYYY-####` (not `PO-`, which is Planning's) |
| 06 | Moulding | `mould-production` | 5181 | MOULDING | (hourly mould counts) |
| 07 | Core Shop | `core-shop` | 5207 | CORE | Core ID / core batch `CB-YYYYMMDD-###` |
| 08 | Melting | `heat-production` | 5182 | HEAT | Furnace ID, Heat ID |
| 09 | Metallurgy & Lab | `metallurgy-lab` | 5209 | LAB | Test ID `LT-YYYYMMDD-###` |
| 10 | Pouring & Heat Allocation | `pouring` | 5185 | POURING | Pour Record ID `PR-YYYYMMDD-###` |
| 11 | Shakeout & Recovery | `shakeout-recovery` | 5211 | RECOVERY | Casting Lot ID `CL-YYYYMMDD-###` |
| 12 | Fettling & Shot Blasting | `fettling` | 5212 | FETTLING | Fettling record `FT-YYYYMMDD-###` |
| 13 | Heat Treatment | `heat-treatment` | 5213 | TREATMENT | Treatment Batch ID `TB-YYYYMMDD-###` |
| 14 | Quality & NDT | `quality` | 5214 | QUALITY | Inspection Lot ID `IL-YYYYMMDD-###` |
| 15 | Machining & Outsourcing | `machining` | 5215 | MACHINING | Machining job `MJ-YYYYMMDD-###` |
| 16 | WIP & Traceability | `wip-traceability` | 5216 | WIP | (none; reads everything) |
| 17 | Finished Goods & Dispatch | `dispatch` | 5217 | DISPATCH | FG Lot ID `FG-YYYYMMDD-###`, Dispatch ID `DN-YYYY-####` |
| 18 | Maintenance & Utilities | `maintenance` | 5218 | MAINT | Asset ID `AS-####`, Breakdown `BD-YYYY-####`, Work order `WO-YYYY-####` |

## Read APIs

### Phase 1 (already built)

**02 PRODUCT**
- `parts` (`status` = approved by default): `[{part_no, description, category, material_code, rev, status, net_wt, gross_wt, target_wt, route}]`.
  `route` is an array of steps `{op, outsourced, note}`; `op` is an operation key such as `moulding`, `fettling`,
  `shot_blasting`, `heat_treatment`, `machining`, `final_inspection`. Readers also accept plain names ("Heat treatment").
- `part` (`part_no`)
- `materials`: `[{code, family, standard, description, chemistry:{El:{min,max}}, mechanical}]`
- `customer_parts`

**03 PATTERN**
- `patterns`: `[{pattern_code, description, layout:[{part_no,cavities}], total_cavities, pair_group_id}]`
- `pattern` (`code`)
- `layouts_for_part` (`part_no`)

**04 PLANNING**
- `plan` (`from`, `to`): approved lines `[{date, order_id, part_no, pattern_code, planned_moulds, planned_pieces, priority}]`
- `orders`

**06 MOULDING**
- `moulds_by_day_part` (`from`, `to`): `[{date, part_no, moulds}]`. In an hour run by one pair, each part of the pair
  gets the hour's full moulds (every mould held every part), so these rows must never be added up across parts.
- `moulds_by_hour` (`date`)
- `moulds_by_day_pair` (`from`, `to`): `[{date, pair_code, source: "pattern"|"local", moulds, estimated_pieces, parts:[{part_no, cavities, moulds, estimated_pieces}]}]`.
  `moulds` = moulds made with the whole pair running; `estimated_pieces` = `moulds` × the pair's pieces per mould.
  Per part, `moulds` covers every hour the part ran that day (together, alone or with another part). Pieces are
  estimates and `null` when a cavity is unknown. Days a pair didn't run together are left out.
- `pairs`: `[{pair_code, source, patterns, complete, total_cavities, parts:[{part_no, part_name, cavity}]}]`.
- **Pairing source.** Parts on an approved 03 layout take its cavities and `pair_group_id` (`PG-<pattern>`); a part
  on two pair layouts is not auto-paired, and a part whose layouts disagree on cavities has `cavity: null`. Other
  parts take 06's own pairing list (`part_pairs`; codes like `PR-001`, at most 2 parts, never `PG-`). When 03 is not
  linked or doesn't answer, only 06's own list is used. Pairing is applied when read, so changing it re-counts past hours.

**08 HEAT** (function `summary`, not `api`)
- `heats` (`date`): `[{heat_no, date, furnace, grade, status, tapped_at, weight_kg, weight_basis, part_nos, moulds, pieces, missing}]`
  - `grade`: the material code (02 `parts.material_code`) shared by every part logged on the heat. `null` when 02 is
    not linked, a part is not an approved 02 part, or the parts have different material codes.
  - `weight_kg`: kg of metal in the castings poured from the heat = Σ moulds × cavities × casting weight, to 0.1 kg.
    Casting weight is 02's `gross_wt` (as cast), or `net_wt` when no gross weight is set; cavities come from 03's
    approved `patterns` layouts. It is an estimate from the castings, not a scale reading of tapped metal (runners,
    risers that are not in `gross_wt`, pigged and spilled metal are not in it). `null` when 02 or 03 is not linked,
    or any part of the heat has no weight, no single cavity count (its layouts disagree) or no moulds logged. Never a
    partial sum.
  - `weight_basis`: `"castings"` when `weight_kg` is set, else `null`. Kept so a scale reading can be added later.
  - `part_nos`: the parts logged on the heat. `moulds`: moulds logged (parts made together in one mould, i.e. in one
    03 layout, count once); `null` when none. `pieces`: moulds × cavities, `null` when a cavity count is unknown.
  - `missing`: part numbers that kept `weight_kg` at `null` (empty when the masters are not linked).
  - `tapped_at` stays `null`: the app records the hour, not the tap time. `status` is `"completed"`.
  - 08 links to 02 (`PRODUCT_*`) and 03 (`PATTERN_*`) for this. Both are optional.

**10 POURING**
- `pours` (`from`, `to`): `[{pour_id, date, heat_no, furnace, pattern_code, pair_group_id, moulds_poured, moulds_scrapped, lines:[{part_no, cavities, estimated_pieces}]}]`
- `poured_by_part` (`from`, `to`)

### Phase 2

**07 CORE**
- `core_batches` (`from`, `to`): `[{batch_id, date, part_no, core_box, made, ok, rejected}]`
- `core_stock`: `[{part_no, core_box, available}]`

**09 LAB**
- `heat_results` (`date`): `[{heat_no, date, furnace, grade, status: "pending"|"approved"|"held"|"rejected", tested_at, chemistry:{El: value}}]`
- `heat_result` (`heat_no`, `date` optional: latest heat with that number): one `heat_results` row plus `reason`, `decided_at`; `null` when not tested yet. `heat_results` includes pending and held heats so Pouring can see why a heat is not approved.

**11 RECOVERY**
- `casting_lots` (`from`, `to`): `[{lot_id, date, pour_id, heat_no, pattern_code, pair_group_id, part_no, estimated_pieces, recovered_pieces, rejected_pieces, status: "open"|"closed"}]`
- `casting_lot` (`lot_id`): the same, plus `{mould_count, notes}`

**12 FETTLING**
- `fettling` (`from`, `to`): `[{record_id, date, lot_id, part_no, pieces_in, cleaned_pieces, rejected_pieces}]`
- `lot_cleaned` (`lot_id`): `{lot_id, cleaned_pieces, rejected_pieces}`

### Phase 3

**13 TREATMENT**
- `batches` (`from`, `to`): `[{batch_id, date, furnace, cycle, status: "loaded"|"done"|"failed", lots:[{lot_id, part_no, pieces}], treated_pieces}]`

**14 QUALITY**
- `inspection_lots` (`from`, `to`): `[{inspection_id, date, lot_id, part_no, stage, pieces_inspected, accepted, rejected, rework, disposition: "accepted"|"rejected"|"partial"|"hold"}]`
- `accepted_available`: `[{inspection_id, lot_id, part_no, accepted, taken}]`. `taken` = pieces already moved to FG.

**15 MACHINING**
- `jobs` (`from`, `to`): `[{job_id, date, lot_id, part_no, pieces_in, machined_ok, rejected, outsourced_to: string|null, status: "open"|"sent"|"received"|"done"}]`

**16 WIP**
- `genealogy` (`lot_id`): `{lot_id, part_no, heat_no, pour_id, pattern_code, stages:[{stage, ref, date, pieces_in, pieces_out}]}`
- `wip_by_stage`: `[{stage, part_no, pieces}]`
- Stage names used by WIP: `pour_estimate`, `recovery`, `fettling`, `treatment`, `inspection`, `machining`, `final_inspection`, `fg`, `dispatch`. `pour_estimate` and `dispatch` are shown in the history but are not WIP.

### Phase 4

**01 CUSTOMER**
- `customers`: `[{customer_id, code, name, status}]`
- `open_orders`: `[{order_id, line, customer_id, customer_name, part_no, qty, due_date, dispatched, balance, priority}]` — approved orders, balance > 0. `dispatched` is `null` when Dispatch is not connected (then `balance` = `qty`).

**05 STORES**
- `stock`: `[{material_code, description, uom, on_hand, reorder_level, below_reorder}]`
- `issues` (`from`, `to`): `[{issue_id, date, material_code, qty, uom, issued_to, ref}]`

**17 DISPATCH**
- `fg_stock` (`part_no`, `include_empty`): `[{fg_lot_id, part_no, pieces, available, received, inspection_id}]`. `pieces` =
  on hand, `available` = on hand less pieces picked on draft notes, `received` = pieces received into the lot (Quality
  counts these as taken; WIP as the FG stage's pieces in). Lots with nothing on hand are left out unless
  `include_empty=1`, which adds those received in the last 366 days.
- `dispatches` (`from`, `to`): `[{dispatch_id, date, customer_id, order_id, order_line, part_no, pieces, vehicle, invoice_no, lots:[{fg_lot_id, pieces}]}]` — one row per dispatch-note line. `customer_id`/`order_id`/`order_line` are `null` on typed notes. Customer & Order counts pieces on `order_line`; WIP traces `lots` back to FG lots.

### Phase 5

**18 MAINT**
- `assets`: `[{asset_id, name, type: "furnace"|"moulding"|"core"|"shotblast"|"treatment"|"machine"|"utility"|"other", location, status: "running"|"down"|"maintenance"|"retired"}]`
- `breakdowns` (`from`, `to`): `[{bd_id, asset_id, asset_name, start, end, minutes, cause}]`

## EC2 `facts`, by app

Each app sends only its own keys, for today's production date.

| App | facts |
|---|---|
| 06 | `date, moulds_today, moulds_by_hour[], moulds_by_part[], moulds_by_pair[]` (`{key: pair code, value: moulds together, pieces?: estimated}`; `moulds_by_part` gives each part of a pair the full count) |
| 08 | `date, heats_today, heats_by_furnace[]`; with 02 linked also `tonnes_today, tonnes_by_furnace[], heats_without_weight_today` (tonnes of the heats whose `weight_kg` is known; the heats left out are counted, not guessed) |
| 10 | `date, moulds_poured_today, estimated_pieces_today, heats_poured_today, poured_by_part[], poured_by_pair[]` |
| 04 | `date, planned_moulds_today, orders_open, orders_overdue` |
| 01 | `date, customer_orders_open, order_pieces_due_7d` |
| 05 | `date, materials_below_reorder` |
| 07 | `date, cores_made_today, cores_rejected_today` |
| 09 | `date, heats_tested_today, heats_held_today` |
| 11 | `date, recovered_pieces_today, recovery_by_part[]` (`{key: part, value: recovered, pieces: estimated}`) |
| 12 | `date, cleaned_pieces_today` |
| 13 | `date, treated_pieces_today` |
| 14 | `date, accepted_pieces_today, rejected_pieces_today` |
| 15 | `date, machined_pieces_today` |
| 16 | `date, wip_pieces` |
| 17 | `date, dispatch_ready_pieces, dispatched_pieces_today` |
| 18 | `date, assets_down, breakdown_minutes_today` |

- Lists are `[{key, value, pieces?}]`, at most 200 rows.
- Counts are numbers ≥ 0.
- A missing source is left out, never sent as 0.
