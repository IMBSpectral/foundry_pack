# Foundry Pack: gap analysis

What each of the 18 apps does today, what a mature foundry system has in the same area, and what to build next so the pack can be installed at a new foundry with little extra work.

Written 11 Dec 2026 from:
- the plan, *Foundry Operating System, 18 Applications Architecture* (8 Dec 2026);
- the code in `apps/<slug>`: `src/pages`, `functions/api.ts`, `functions/_shared/model.ts` and `schema/app.sql`;
- `docs/CONTRACTS.md`;
- web research on foundry ERP/MES products and foundry practice (sources are in each section and in the list at the end).

No client data was read. Nothing in this document comes from a live server.

## How to read the tables

| Column | Meaning |
|---|---|
| **Priority** | **Must** = a new foundry will expect it before it pays. **Should** = most foundries will ask for it in the first months. **Nice** = it sets the product apart, but nobody refuses to buy without it. |
| **Effort** | **S** = a few days. **M** = one to two weeks. **L** = more than two weeks, or it touches several apps. |
| **Needs data from** | Other apps (by number) whose read API the feature uses. "–" means none. |
| **In plan?** | **Yes**: the PDF plan names it. **Partly**: the plan names the area but not this detail. **No**: not in the plan. |

## Contents

1. [Summary](#summary)
2. [Top 20 to build next](#top-20-to-build-next)
3. Modules: [01](#01-customer--order) · [02](#02-product--engineering) · [03](#03-pattern--tooling) · [04](#04-production-planning) · [05](#05-raw-material--stores) · [06](#06-moulding-mould-production) · [07](#07-core-shop) · [08](#08-melting-heat-production) · [09](#09-metallurgy--lab) · [10](#10-pouring--heat-allocation) · [11](#11-shakeout--recovery) · [12](#12-fettling--shot-blasting) · [13](#13-heat-treatment) · [14](#14-quality--ndt) · [15](#15-machining--outsourcing) · [16](#16-wip--traceability) · [17](#17-finished-goods--dispatch) · [18](#18-maintenance--utilities)
4. [Cross-cutting gaps (installing at any foundry)](#cross-cutting-gaps-installing-at-any-foundry)
5. [Sources](#sources)

---

## Summary

**What the pack does well.**
- The lot chain from pour to dispatch is complete: pour → casting lot → fettling → heat treatment → inspection → machining → FG lot → dispatch note.
- Stage quantities are kept separate and are never added together: estimated, recovered, cleaned, treated, accepted, stocked and dispatched pieces.
- Every link between apps is optional, so an app still works on its own.
- The 16 apps built on the shared kit have the same roles, settings, signed audit log, change control (draft → approve) and CSV export.

**The three biggest themes in the gaps.**

1. **Weight and metal are missing.**
   - The pack counts pieces and moulds well, but it hardly records kilograms.
   - Melting (08) records no tonnage, no grade and no charge. Its feed sends `weight_kg: null` and `grade: null`.
   - As a result, nobody can see metal yield (good casting weight against metal melted), melt loss, kWh per tonne, cost per casting, or lining life by tonnage.
   - The live IOTx Heats app has started on this with its tonnage calculation.
2. **Moulding (06) and Melting (08) are the most used apps, but they are the least "installable".**
   - Both were built first, for one plant, before the shared kit existed.
   - Things are hard-coded:
     - four furnaces named F1–F4 in two fixed sections;
     - lining every 55 heats and patching every 15;
     - a breakdown list copied from one plant's sheet;
     - a 07:00 day start.
   - Both use their own login and role tables instead of the kit's.
   - Moulding has no sand testing, no mould identity and no part pairing per mould. Part pairing is already in the live IOTx Mould app.
3. **Paperwork and Indian compliance are thin.**
   - The only printable document is the packing list in 17.
   - None of these exist yet: heat sheet, job card, material test certificate (MTC), delivery challan, GST e-invoice / e-way bill handover, barcode labels, or ASN to OEM portals.
   - These are the papers a foundry's customers and the tax system actually ask for.

---

## Top 20 to build next

The list is ordered by value when installing the pack at a new foundry: first what blocks a go-live, then what customers and auditors ask for, then what pays back in the first months.

| # | What to build | Why | Apps touched |
|---|---|---|---|
| 1 | **Setup wizard and master-data import templates.** Plant name, shifts, day start, time zone and units. Then Excel/CSV templates for parts, grades, patterns, customers, suppliers, materials, furnaces, machines and assets, with a check before anything is saved. | Today each app is set up by hand and only 01, 02 and 04 can import. This is the biggest saving on every install. | All (kit), 02, 03, 05, 08, 18 |
| 2 | **Remove plant-specific hard-coding from Moulding and Melting, and move both onto the shared kit.** The changes: <br>• furnace list and sections become settings; <br>• lining and patch limits become settings per furnace; <br>• breakdown categories become a setting; <br>• day start and lunch become settings; <br>• the kit's login, roles and audit log replace each app's own. | Without this, every new foundry needs code changes in its two busiest apps. | 06, 08 (kit) |
| 3 | **A proper heat record in Melting.** Grade, charge weight, liquid metal tapped (kg), tap time, tap temperature and status, with a daily and monthly tonnage report. This is the "tonnage calculation" already in the live IOTx Heats app. | Lab, Pouring, costing, energy and yield all need heat weight and grade. Today the feed sends nulls. | 08 → 09, 10, 18, 04 |
| 4 | **Part pairing per mould in Moulding.** Pick the pattern for each hour, not only the part. The pattern's approved layout from 03 gives the parts and pieces per mould (for example LH + RH, or 2 + 2). The app then shows moulds and estimated pieces per part and per pair. This is already in the live IOTx Mould app. | Estimated pieces and pair-wise production are on the plan's owner dashboard. Today Moulding splits an hour's moulds between parts by hand, or equally. | 06, 03, 10, 04 |
| 5 | **Charge-mix record and calculator.** <br>• Record what went into each heat: scrap, pig iron, returns, ferro-alloys, with kg and stores batch. <br>• Suggest a mix that hits the grade's target chemistry. <br>• Draw the charged material out of stock. | This is the heart of melt-shop control and of metal cost, and the plan names it ("Charge Preparation"). | 08, 05, 02, 09 |
| 6 | **Printable documents from one shared template engine.** Heat sheet, moulding shift report, job/route card, material test certificate (MTC), delivery challan, packing list, inspection report and HT batch card, each with the company letterhead and QR code. | Customers, auditors and the shop floor run on paper. Only 17 prints today. | 08, 06, 09, 13, 14, 15, 17 (kit) |
| 7 | **Material test certificate (MTC) per dispatch.** Build an EN 10204 type 3.1 certificate automatically for each heat in a dispatch, from the lab chemistry, mechanical tests, heat treatment and final inspection. | OEM and IATF customers refuse a lot without one. | 09, 13, 14, 17, 02 |
| 8 | **GST invoice / e-way bill handover in Dispatch.** <br>• Tax invoice and delivery challan data: HSN code, GST rates, values. <br>• Export in the government's e-invoice (IRN) and e-way bill JSON format, or an API through a GST provider (GSP). <br>• Store the IRN, QR code and e-way bill number on the dispatch note. | Every truck that leaves needs these. Today 17 only stores an invoice number typed in. | 17, 01, 02 |
| 9 | **Barcode/QR labels and scanning.** Print a label for each casting lot, FG lot, core batch, material batch and pattern. Scan to receive, issue, move or inspect. | Typing lot IDs on a phone is slow and leads to mistakes. Labels are also what an auditor checks for traceability. | 05, 07, 11–17, 03 |
| 10 | **Metal yield and the weight chain.** Melted kg (08), tapped kg, poured kg (10, using 02's gross weight), good castings × net weight (11, 14). Show yield % per part and per pattern. | Yield is the most important money KPI in a foundry. It explains where liquid metal goes (risers, runners, spills, rejects). | 02, 08, 10, 11, 14, EC2 |
| 11 | **Sand testing in Moulding.** Moisture, GCS (green compressive strength), compactability, permeability, active clay and LOI (loss on ignition), per sample and shift, with limits per sand recipe and a red/amber/green status. | Sand problems cause most casting defects. The plan names it ("Sand Testing"). | 06 (later 14 for defect links) |
| 12 | **Pouring controls.** <br>• Pour-temperature window per grade or part. <br>• A fade timer for SG iron: minutes from treatment to the last mould. <br>• A ladle register. <br>• Lab hold blocks pouring. | Stops castings being poured outside the window, which is a common cause of scrap and a typical audit finding. | 10, 02, 09, 08 |
| 13 | **Defect analysis and CAPA.** <br>• Defect Pareto by part, pattern, heat, shift and moulding line. <br>• 8D / corrective-action records. <br>• Customer complaints linked to lots. | IATF customers ask for this at every review. 14 already records defect codes. | 14, 11, 12, 03, 06, 01, 16 |
| 14 | **Costing per casting.** Metal (charge mix + melt loss + yield), sand and cores, energy (kWh × tariff), labour and overhead per kg. Compare against the quoted price per kg. | Owners want to know which parts lose money. The plan lists costing under 01 and 15. | 01, 02, 05, 06, 07, 08, 10, 12, 18 |
| 15 | **Mobile and offline shop-floor entry.** Big-button phone screens for hourly moulds, heats, pours, shakeout and fettling. Entries are queued when the Wi-Fi drops. | Foundry floors have poor Wi-Fi and gloved users. | 06, 08, 10, 11, 12, 13 (kit) |
| 16 | **Notifications for all apps.** Take 06's escalation (in-app, then email, then WhatsApp by level) into the kit. Then add rules such as "heat on hold", "lot waiting > N days", "calibration due", "PM overdue" and "stock below reorder". | Today only 06 sends messages. | All (kit) |
| 17 | **Furnace energy and lining life.** <br>• kWh per heat from a meter reading or a typed figure. <br>• kWh per tonne. <br>• Lining campaign: heats and tonnes per lining, patches and why each lining ended. | Power is a top-three cost. Lining life is a key furnace KPI. | 08, 18 |
| 18 | **Documents and photos on every record.** Use the suite's Files app for drawings (02), inspection photos and reports (14), NDT films, calibration certificates (09, 18), PPAP files and dispatch proofs. | Today drawings are a URL field and nothing else can hold a file. | 02, 03, 09, 13, 14, 17, 18 (Files) |
| 19 | **Holds that reach every app, plus an approval matrix.** A lab or quality hold on a heat or lot blocks it in 10–17, and 16 shows it. One place sets who approves what, by amount or role. | The plan's "exception-first workflow". Holds today stay inside the app that made them. | 09, 14, 16, 10–17 (kit) |
| 20 | **Multi-plant, units and Hindi.** A plant ID on every record and a plant filter. kg/t and °C/°F settings. A Hindi screen-text pack for shop-floor screens (06, 08, 10, 11, 12). | Group foundries have two or three plants, and most operators prefer Hindi or a regional language. | All (kit) |

---

## 01 Customer & Order

**Today**
- Customer master: ID CU-####, code, tax ID, billing and shipping addresses, contacts, payment terms, status.
- Sales orders (SO-YYYY-####) with lines, the customer's PO number and date, and change control: draft → approve, amendments as revisions.
- A delivery schedule per order line. Balance to dispatch per line, read from 17.
- Due-date buckets and an overview. CSV import of orders (with a template) and CSV export.
- Backdated entry for go-live, behind a setting.
- Reads approved parts from 02.

**What mature systems have.**
- Customer schedules imported from Excel and turned into orders [R-ramco].
- ASN (advance shipping notice) against OEM call-offs on supplier portals [R-asn].
- A raw-material price clause: the price per kg moves with a pig-iron or scrap index each month or quarter [R-surcharge], [R-pigiron].
- Quotations built from costing [R-canias].
- MSME payment tracking (section 43B(h): 45-day limit) [R-43b].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Enquiry and quotation.** <br>• Enquiry → quote with revisions. <br>• Price per kg or per piece built from part weight (02), grade, yield and costing. <br>• Won or lost. | Should | L | 02, costing | Yes |
| 2 | **Raw-material escalation clause per customer.** A base price, an index (pig iron or scrap) and a formula. It reprices open order lines each month or quarter. | Should | M | – | No |
| 3 | **Schedule import from OEM formats.** Monthly schedules and daily call-offs from Excel or portal exports. Show the difference against the last schedule. | Must | M | – | Partly |
| 4 | **Customer requirements per part.** Customer-specific requirements (CSR): MTC needed, PPAP level, packing standard, NDT needed, marking. Shown to 14 and 17. | Must | M | 02 | Yes |
| 5 | **Customer complaints register.** Complaint → lot / heat (16) → 8D in 14 → closure, with a response-time target. | Must | M | 14, 16 | Yes |
| 6 | **Order acknowledgement and confirmation PDF** to send to the customer. | Should | S | – | Partly |
| 7 | **Credit control.** Credit limit, overdue invoices, and a hold on dispatch when over the limit (enforced in 17). | Should | M | 17 | No |
| 8 | **GST details.** GSTIN check (format and checksum), state code, place of supply, and whether the customer is in a special economic zone (SEZ) or an exporter. Needed for e-invoices. | Must | S | – | Partly |
| 9 | **Sales analytics.** Order book in tonnes and value, revenue by customer, on-time delivery % per customer. | Should | M | 17, 02 | Yes |
| 10 | **Customer portal (read-only).** The customer sees order status, dispatches and MTCs. | Nice | L | 17, 09 | No |
| 11 | **Returnable packaging (bins) balance per customer:** bins sent, returned, and still at the customer. | Nice | M | 17 | No |

---

## 02 Product & Engineering

**Today**
- Part master: part number, description, category, grade, weights (net, gross, target), process route (a list of operations), quality notes and spec notes.
- Change control (draft → approve), with a revision history and the fields that changed.
- Materials (grades): family, standard, chemistry limits per element, mechanical minimums.
- Drawings: number, revision, title, URL.
- Customer part numbers and customer drawing numbers.
- Import of parts. Other apps read only approved parts.

**What mature systems have.**
- A grade master with tensile, yield and elongation minimums, and the heat-treat condition each grade needs [R-a536].
- Formula-based gross weight [R-canias].
- Control plan and PFMEA per part [R-ppap].
- Weight ↔ pieces conversion for delivery [R-unitop].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Poured weight per mould per pattern.** Castings + runners + risers (the "bunch weight"). Needed for yield and metal planning; it may sit in 03. | Must | S | 03 | Partly |
| 2 | **Grade master with target (aim) chemistry and tighter internal limits.** Customer limit vs internal limit; carbon equivalent (CE) range; residual Mg (magnesium) for SG iron. | Must | S | – | Yes |
| 3 | **Process parameters per part.** Pour temperature window, cooling time before shakeout, HT cycle, NDT method and sampling. Read by 10, 11, 13 and 14. | Must | M | – | Partly |
| 4 | **Inspection / control plan per part.** Characteristics, method, gauge, frequency and limits. Read by 14. | Must | M | – | Yes |
| 5 | **Drawing files stored in the Files app,** not as a URL. Show the current revision; older revisions are marked superseded. | Should | S | Files | Yes |
| 6 | **Engineering change notes (ECN).** Reason, customer approval reference, and when it takes effect (from date or heat). | Should | M | 01 | Yes |
| 7 | **PPAP file per part.** The 18 PPAP elements (PPAP: production part approval process, the customer's sign-off before mass production), each with a status and a document. Ends in the part submission warrant (PSW) date. | Should | M | 14, Files | No |
| 8 | **PFMEA (process failure mode and effects analysis) per part.** Failure modes, ratings and actions, linked to the control plan. | Nice | L | 14 | No |
| 9 | **HSN code, unit of sale (pieces or kg) and packing standard per part** (pieces per bin and bin type). Read by 17. | Must | S | – | No |
| 10 | **Part family and complexity class,** for costing and planning (light/medium/heavy, cored or not). | Nice | S | – | No |
| 11 | **Where-used.** Which patterns, core boxes, orders and lots use this part and revision. | Should | S | 03, 07, 01, 16 | Partly |

---

## 03 Pattern & Tooling

**Today**
- Pattern master: code, type, material, flask size, gating notes, life limit with a warning %, location, condition, ownership (own or customer's), mould cycles.
- Change control on the pattern.
- Cavity layout: one line per part with cavities. A layout with two or more parts gets a **Pair Group ID** `PG-<pattern>`.
- Events: repair, damage, inspection, cycles, move, condition change.
- Reads parts from 02. Serves `patterns` to 04, 06, 07 and 10.

**What mature systems have.**
- Pattern, mould and core-box management with location and maintenance cycles [R-unitop].
- Pattern inspection before release [R-unitop].
- Pattern lifecycle tracking [R-icast].
- Pattern change time as a scheduling factor [R-synchro].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Mould cycles counted automatically** from moulds made in 06 (today they are typed as an event). Warn at the warning %, and block when the life limit is reached. | Must | S | 06 | Yes |
| 2 | **Position per cavity in the layout** (cavity 1 = LH, cavity 2 = RH …) and a cavity that can be blocked. A blocked cavity lowers the pieces per mould until it is repaired. | Should | M | – | Yes |
| 3 | **Weights per layout:** casting weight per cavity, runner/riser weight and total poured weight. This feeds yield. | Must | S | 02 | Partly |
| 4 | **Core needs per layout:** which core box, and how many cores per mould. Read by 07 for readiness. | Should | S | 07 | Partly |
| 5 | **Pattern issue and return log.** Issued to the moulding line, or to an outside repairer on a job-work challan, and returned. | Should | S | 15 (challan) | Yes |
| 6 | **Pattern repair work orders and cost,** with the time the pattern was out of service. | Should | M | 18 | Yes |
| 7 | **Customer-owned pattern register.** Customer approval of changes, insurance value, and a yearly balance confirmation. | Nice | S | 01 | Partly |
| 8 | **Pattern changeover time per moulding line** (standard and actual), for planning in 04. | Nice | S | 06, 04 | No |
| 9 | **Pattern photo and layout drawing** in the Files app. | Should | S | Files | Yes |
| 10 | **First-off approval after repair.** The first moulds after a repair must pass in 14 before the pattern is "available" again. | Nice | M | 14 | No |

---

## 04 Production Planning

**Today**
- Demand list (manual, or CSV import), production orders (PO-YYYY-####) with priority and sort order.
- Weekly plans (PL-<Monday>) with change control.
- Capacity settings: moulds/hour, hours/day, heats/day, kg/heat, shifts. Capacity load.
- Suggested schedule; moulds needed = qty ÷ cavities (from 03).
- Material need by grade. Plan vs actual, from 06 (moulds made) and 10 (poured).

**What mature systems have.**
- Moulds as the limiting capacity, with pattern change time [R-synchro].
- Melt scheduling [R-icast].
- MRP (material requirement planning) and automatic planning of metal, mould and tool needs [R-ramco], [R-canias].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Read demand straight from 01's open order lines and schedules** (today the screen says demand is typed or imported). | Must | S | 01 | Yes |
| 2 | **Melt plan.** Tonnes of liquid metal per grade per day = planned moulds × poured weight. Compare against furnace capacity and heats per day. | Must | M | 02, 03, 08 | Yes |
| 3 | **Shift-wise and hourly schedule per moulding line,** including pattern sequence and changeovers. | Should | L | 03, 06 | Yes |
| 4 | **Core plan.** Cores needed per day from the mould plan, sent to 07. | Should | S | 03, 07 | Partly |
| 5 | **Material requirement (MRP) sent to 05.** Charge materials per grade from the charge mix; sand, bentonite and resin per mould; raise purchase requests. | Should | M | 05, 08 | Yes |
| 6 | **Feasibility check before accepting an order:** pattern available and not near end of life, capacity free, lab grade approved. | Should | M | 03, 01 | No |
| 7 | **Downtime and maintenance windows from 18** (planned shutdowns, lining days) taken off capacity. | Should | S | 18, 08 | Partly |
| 8 | **Over-plan for expected rejection.** Plan qty = order qty ÷ (1 − last 3 months' rejection % for the part). | Should | S | 14 | No |
| 9 | **Promise date (ATP).** When can we deliver N pieces, given the plan and WIP? | Nice | M | 16, 17 | No |
| 10 | **Plan-adherence KPI** per week and per line (planned moulds vs made vs poured vs accepted). | Should | S | 06, 10, 14 | Yes |

---

## 05 Raw Material & Stores

**Today**
- Suppliers (approved flag), materials (unit, category, reorder level, grade).
- Purchase requests → purchase orders with approval and a four-eyes rule.
- GRN against PO with vehicle, challan and invoice numbers. Batches per GRN line, with supplier lot and certificate reference.
- Incoming inspection (accepted/rejected qty). Issues to departments with FIFO batch picking.
- Stock ledger, below-reorder alert, CSV export.

**What mature systems have.**
- Heat-number-wise stock and consumption per heat and per ladle [R-ramco], [R-vasy].
- Charge quality affects energy: sand on scrap +25 kWh/t, rusty scrap +25–30 kWh/t [R-fp-energy].
- Job-work challans (Rule 45) and the ITC-04 return [R-rule45], [R-itc04].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Issue against a heat.** Charge materials issued to a Heat ID from 08's charge record, not only to a department. | Must | M | 08 | Yes |
| 2 | **Weighbridge entry** for scrap and pig iron (gross, tare, net, vehicle), with photos. | Should | M | Files | No |
| 3 | **Scrap grading at receipt:** grade, rust/sand/oil deductions, and the accepted weight that is paid for. | Should | S | – | Partly |
| 4 | **Chemistry per incoming batch** (supplier certificate or own spectro). Used by the charge calculator. | Should | M | 09 | Partly |
| 5 | **Physical stock count (reconciliation).** Count sheet → difference → approved adjustment. | Must | M | – | Yes |
| 6 | **Foundry returns as stock.** Runners, risers and rejected castings returned to the melt as "own returns" by grade, with weight from 11, 12 and 14. | Must | M | 11, 12, 14 | No |
| 7 | **Consumables per unit:** bentonite, coal dust and resin per mould; inoculant per tonne. Compare against standard. | Should | M | 06, 07, 08 | Yes |
| 8 | **Moving-average or FIFO valuation** of stock, for costing. | Should | M | – | No |
| 9 | **GST on purchase:** HSN code, tax rates, input credit fields, and a purchase register export. | Should | M | – | No |
| 10 | **Supplier rating:** on-time %, rejection %, price trend. | Nice | S | – | Partly |
| 11 | **Payment due list for MSME suppliers** under section 43B(h) (15 days without agreement, at most 45 with one). | Nice | S | – | No |

---

## 06 Moulding (Mould Production)

The most mature app, with 08. It was built for one plant before the shared kit existed.

**Today**
- Hourly entry: 24 one-hour slots from 07:00. Moulds per hour, stoppage minutes with cause and reason, and breakdown category/sub-category (a fixed list copied from one plant's sheet).
- Part(s) run in the hour. Several parts can share an hour, and the moulds are split between them by hand or equally (`part_split`).
- Pattern change recorded in the hour (`pc`).
- Daily goal with a goal banner and a forecast. Shifts and lunch slots, week-offs.
- Three-level escalation when an hour misses target: operator reminder → manager → admin, by email and WhatsApp (Twilio). A message suggests fixes by cause.
- Dashboards: overview, hourly, losses, reason impact, period, day detail, data quality.
- AI recommendations and an AI assistant. Admin PDF report, part totals export.
- Reads parts from 02 and cavity layouts from 03 (optional). Serves moulds to 04, 10 and 18.
- Own login and role tables. It does not use the kit, so it has no kit audit log or change control.

**What mature systems have.**
- Green-sand tests every 2–3 hours: compactability, GCS, moisture and permeability. Methylene-blue (MB) clay every ~1.5 hours. Grain fineness (AFS GFN) and LOI weekly. Control charts per property [R-mc372], [R-mc387].
- Mixer water dosed to a target compactability; bentonite dosed by weight [R-hartley].
- New-sand addition and sand-to-metal ratio as KPIs (target under 2% new sand) [R-p2sand].
- Mould hardness measured mould by mould [R-mc2981].
- A data record per mould, with OEE (overall equipment effectiveness: availability × speed × quality) and downtime from the moulding line's controller [R-monitizer].
- Mould accuracy (mismatch) checks [R-disamac].

### Part pairing (already in the live IOTx Mould app, missing here)

> **Status (Dec 2026):** the live app's pairing is now in 06 (Part pairing tab, paired parts picked together in the
> hourly entry, each part counts every mould of the pair, cavities and estimated pieces, pair-wise totals with a
> balance gap, `moulds_by_day_pair` and `pairs` reads, `moulds_by_pair` EC2 facts). Pairs come from 03's layouts when
> linked, else from 06's own list. Still open from the list below: entry by pattern (not by part), a cavity blocked
> for one day, and the feeds to 10/04/03 per pattern.

A pattern plate often carries two different parts, for example a left-hand and a right-hand bracket, or 2 × A + 2 × B. One mould then gives a fixed set of pieces of each part. What the feature needs:
- **Entry by pattern, not by part.** The operator picks the pattern (or pair group) running in the hour. The parts and pieces per mould come from 03's approved layout, so nobody types a split.
- **Pieces per part per hour** = moulds × cavities of that part. It is shown as an *estimate*, like in 10.
- **Pair-wise totals:** moulds and estimated pieces per pair group per day, as in the plan's owner dashboard ("pair-wise production").
- **Odd pairs.** A cavity blocked for the day (for example a broken pattern half) changes pieces per mould for that day only.
- **Balance check.** For pairs that must ship together (LH/RH), show the gap between the two parts' running totals.
- **Feeds:** 10 (moulds waiting to pour per pattern), 04 (plan vs actual by pattern), 03 (mould cycles per pattern).

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Part pairing per mould** (see above). | Must | M | 03 | Yes ("Pair Management", "Part-wise Production") |
| 2 | **Configurable plant setup:** <br>• moulding lines/machines (more than one line); <br>• breakdown categories; <br>• day start and slot length; <br>• move onto the kit (login, roles, audit, settings). | Must | L | – | Partly |
| 3 | **Sand test log:** moisture %, GCS, compactability %, permeability, active (MB) clay, LOI, temperature. Per sample with time and shift, with limits per sand recipe and a red/amber/green status. | Must | M | – | Yes ("Sand Testing") |
| 4 | **Sand recipe master and mixer additions:** new sand, return sand, bentonite, coal dust and water per batch, with recipe revisions. | Should | M | 05 | Yes |
| 5 | **Mould rejection and mould inspection:** moulds broken or rejected before pour, by reason (crush, drop, mismatch, soft mould). Good moulds = made − rejected. | Must | S | – | Yes ("Mould Inspection") |
| 6 | **Mould queue:** moulds made but not yet poured, per pattern, read against 10. It warns when a mould has waited too long (it dries out). | Should | S | 10 | Yes ("Mould Queue") |
| 7 | **Mould ID (if the plant numbers moulds or boxes),** or a batch ID per hour and pattern. This lets 10 and 11 trace a casting to its mould hour and sand test. | Should | M | 10, 11 | Yes ("Mould Identification") |
| 8 | **Line OEE** = availability × performance (moulds vs rated speed) × quality (good moulds). Show the six big losses. | Should | M | 18 | Partly ("Production Efficiency") |
| 9 | **Sand reclamation and sand balance:** return sand from shakeout (11), new sand added, spill/loss, sand-to-metal ratio. | Nice | M | 11, 08 | Yes |
| 10 | **Mould hardness readings** (cope/drag) per pattern per shift. | Nice | S | – | Partly |
| 11 | **Link stoppages to 18:** a breakdown entry opens or updates a breakdown in Maintenance, so they don't keep two lists. | Should | M | 18 | No |
| 12 | **Core check at mould closing:** cores set per mould against 07's issues, and moulds closed without cores flagged. | Nice | M | 07 | Partly |

---

## 07 Core Shop

**Today**
- Core boxes: parts, cores per box, core weight, process, box life, shot count.
- Core batches (CB-YYYYMMDD-###): made / OK / rejected with reasons, sand reference, operator, machine, curing minutes.
- Core stock (OK − issued), issues to moulding (mould reference, pattern), a typed plan.
- Readiness: cores needed for the day's planned moulds vs stock. CSV export.
- Reads 02, 03 and 04.

**What mature systems have.**
- Core tensile strength logged against core age and mix age [R-core-tensile].
- Store humidity and temperature, because humidity weakens cured cores [R-core-humidity].
- Scratch hardness before use [R-core-scratch].
- Bench life of mixed sand (minutes) [R-core-benchlife].
- Gas evolution and permeability [R-core-gas].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Core sand mix record:** binder and catalyst %, sand batch, mix time, bench life (minutes from mix to shoot), with limits per process (cold box, shell, no-bake). | Should | M | 05 | Yes ("Core Sand Preparation") |
| 2 | **Core property tests:** tensile or transverse strength, scratch hardness, gas, LOI, per batch, with limits. | Should | M | – | Partly ("Core Inspection") |
| 3 | **Core age and FIFO:** made date on stock, an age warning, and issue oldest first. | Must | S | – | Partly |
| 4 | **Curing parameters:** oven temperature and time, or gas/purge time for cold box, against the recipe. | Should | S | – | Yes ("Core Curing") |
| 5 | **Core box shots counted automatically** from batches, with a life warning and a link to repairs (like 03). | Should | S | 18 | Yes |
| 6 | **Core machine status and downtime** (core shooters), shared with 18. | Nice | M | 18 | Yes |
| 7 | **Core needs read from 03's layout** (cores per mould) instead of being typed. | Should | S | 03 | Partly |
| 8 | **Core store conditions:** humidity/temperature log with an alarm above a limit. | Nice | S | – | No |
| 9 | **Core finishing / pasting / coating step,** with its own rejects. | Nice | S | – | Yes ("Core Finishing") |
| 10 | **Core labels** (batch QR) and scan-to-issue. | Should | S | kit labels | No |

---

## 08 Melting (Heat Production)

The most mature app, with 06. It was built for one plant before the kit existed.

**Today**
- Hourly entry per furnace (F1–F4, hard-coded, in two fixed sections): heat code, heats made in the hour, furnace-hours, part(s), moulds, stoppage minutes with reason, note.
- Lining and patching windows per furnace, with a counter (patch every 15 heats, new lining every 55, both hard-coded) and warnings.
- Lunch slots and user shifts. Dashboards: overview, furnaces, hourly, losses, part-wise heats.
- Mould feed from 06.
- Read API `heats` and EC2 facts. The feed sends `grade: null` and `weight_kg: null`.
- Own login and role tables (not the kit), with page-level create/read/update/delete permissions.

**What mature systems have.**
- Least-cost charge-mix optimisation against target chemistry, including the metal left in the furnace (the heel) [R-optimix], [R-foundrymag-ccm].
- Stored charge recipes at the furnace [R-chargeminder].
- Consumption traced to heat and ladle [R-ramco].
- **kWh per tonne:** about 538 kWh/t best practice, 500–560 kWh/t in modern shops [R-doe], [R-junker]. Running at half power adds about 20 kWh/t [R-fp-energy].
- Lining campaign log: about 350–675 heats per lining for iron, about 145 for steel; sintering and coil life recorded [R-lining1], [R-lining2].
- Melt-loss % [R-meltloss].
- Charge-mix optimiser and "molten metal confirmation" in Indian foundry ERP [R-emergys].

### Tonnage calculation (already in the live IOTx Heats app, missing here)

What the feature needs, from foundry practice:
- **Furnace capacity master:** nominal tonnes per furnace (for example 1 t or 3 t), and whether a heel is kept.
- **Per heat:**
  - charge weight in (kg, from the charge record);
  - liquid metal tapped (kg, from a ladle load-cell or crane scale, or capacity × fill % if there is no scale);
  - metal left in the furnace;
  - grade.
- **Results:**
  - tonnes melted per heat, furnace, shift, day and month;
  - melt loss % = (charge − tapped − heel change) ÷ charge;
  - average heat size;
  - tonnes per furnace-hour.
- **Feeds:**
  - 10: metal available, to reconcile against poured weight;
  - 09: grade;
  - 18: kWh/t;
  - 04: melt plan;
  - EC2: tonnes today.

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Tonnage per heat** (see above), with grade, tap time and tap temperature on every heat, so the feed stops sending nulls. | Must | M | – | Partly ("Heat Creation", "Heat Completion") |
| 2 | **Configurable furnace master:** any number of furnaces, capacity, type (induction / cupola / arc), power-supply sharing (which furnaces cannot melt at once), lining and patch limits per furnace. Then move onto the kit. | Must | L | – | Yes ("Furnace Master") |
| 3 | **Charge record per heat:** each material and kg (scrap types, pig iron, returns, ferro-alloys, carburiser), from stores batches. | Must | M | 05 | Yes ("Charging Records") |
| 4 | **Charge-mix calculator:** <br>• suggest kg of each available material to hit the grade's aim chemistry; <br>• account for the heel and for the share of each element that ends up in the metal (the "recovery rate"); <br>• option to pick the lowest-cost mix. | Should | L | 02, 05, 09 | Yes ("Charge Preparation") |
| 5 | **Power per heat:** kWh from a meter reading at start and end, kWh/t, and power-on time. | Must | M | 18 | Yes ("Power Consumption") |
| 6 | **Lining campaign log:** <br>• lining material and batch; <br>• sintering date; <br>• heats and tonnes per lining; <br>• patch dates and kg; <br>• reason the lining ended (wear, crack, metal penetration); <br>• average life trend. | Must | M | 05 | Partly |
| 7 | **Melt timeline per heat:** charge start, melt-down, sample, correction, tap (with temperatures). Gives melt cycle time and power-on vs power-off time. | Should | M | 09 | Yes ("Melting Monitoring") |
| 8 | **Slag record:** slag removed (kg), slag-off times, flux added. | Nice | S | – | Yes ("Slag Management") |
| 9 | **SG treatment / inoculation record:** treatment method, MgFeSi and inoculant kg, treatment time (this starts the fade clock in 10). | Should | M | 10, 09 | Partly |
| 10 | **Heat status from the lab:** show 09's approve / hold / reject on the heat, and block "tap" on a held heat if the plant wants that. | Should | S | 09 | Yes |
| 11 | **Ladle register:** ladle ID, capacity, lining date, preheat, number of uses. This may live in 10, but 08 starts it. | Should | M | 10 | Yes ("Ladle Management") |
| 12 | **Furnace analytics:** heats/day, t/day, cycle time, utilisation %, kWh/t trend, best vs worst shift. | Should | M | 18 | Yes ("Furnace Analytics") |

---

## 09 Metallurgy & Lab

**Today**
- Heats (from 08 or typed) with status pending / approved / held / rejected, the reason, and who decided.
- Tests (LT-YYYYMMDD-###): sample type, spectro chemistry (element list set in settings), CE (carbon equivalent), temperature, nodularity %, microstructure, equipment, and a calibration-overdue flag.
- Check against the grade's chemistry from 02.
- Chemistry corrections: material and kg added.
- Mechanical tests: tensile, yield, elongation, hardness, checked against the grade.
- Decision history. Equipment with calibration due dates. Trends. CSV export.

**What mature systems have.**
- Spectrometer results imported straight onto the heat, with a suggested lowest-cost correction to bring the melt inside internal limits [R-oxsas], [R-hitachi], [R-bruker].
- Thermal analysis (CE and liquidus) [R-thermal].
- Nodularity by image analysis to ASTM E2567 [R-e2567].
- Automatic test certificates [R-ramco]; EN 10204 3.1 rules [R-en10204].
- SPC (statistical process control) on heat chemistry [R-palmer].
- ISO/IEC 17025 calibration intervals and history [R-17025].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Spectrometer file import:** read the spectrometer's CSV/TXT export (or watch a shared folder) so nobody retypes the numbers. | Must | M | – | Partly ("Chemical Analysis") |
| 2 | **Correction calculator:** from the last sample and the bath weight (08 tonnage), suggest kg of FeSi, carburiser, FeMn, Cu and so on to reach the aim, then require a retest. | Should | M | 08, 02, 05 | Yes ("Chemistry Correction") |
| 3 | **Material test certificate (MTC / EN 10204 3.1) per heat or per dispatch,** with chemistry, mechanical results, HT and signatory, as a printable PDF. | Must | M | 13, 14, 17, 02 | Partly ("Laboratory Reports") |
| 4 | **Control charts (SPC) on each element and CE** per grade, with Cpk (a number for how well the process stays inside the limits). Alerts when a trend drifts. | Should | M | – | Yes ("Trend Analysis") |
| 5 | **Microstructure record:** nodularity %, nodule count/mm², pearlite/ferrite %, carbides, graphite form, with photos. | Should | S | Files | Yes |
| 6 | **Test-bar traceability:** test-bar ID per heat (Y-block or keel block), HT condition of the bar, and the tensile machine used. | Should | S | 13 | Partly |
| 7 | **Calibration register to ISO/IEC 17025:** certificate file, standard used, error found, interval, overdue block (no tests on overdue equipment). | Should | M | 18, Files | Yes ("Test Equipment") |
| 8 | **Thermal-analysis values:** CE, liquidus and eutectic undercooling per heat, if the plant has the cups. | Nice | S | – | No |
| 9 | **Sand-lab results moved here or shared with 06,** if the lab tests sand. | Nice | S | 06 | No |
| 10 | **Reported-vs-reality check:** heats poured (10) without an approved lab result, listed daily. | Must | S | 10 | Partly |
| 11 | **Release of a held heat with customer concession** (deviation number, customer approval file). | Should | S | 01, Files | Partly |

---

## 10 Pouring & Heat Allocation

**Today**
- Heats (from 08 or typed), with tapped kg (typed).
- Pour schedule per pattern. Allocations of heats to patterns with pair group and layout.
- Pour records (PR-YYYYMMDD-###): moulds poured and scrapped, temperature, ladle, operator, start/end, metal kg.
- Exceptions (spill, interruption…) with moulds affected.
- Estimated pieces = moulds × cavities per part, with part and pair totals.
- Heat reconciliation and close/reopen. CSV export.

**What mature systems have.**
- Pour temperature, pour time and inoculation success stored per mould [R-monitizer2].
- Ladle serial number linked to the moulds it poured [R-ladle-patent].
- Planned vs actual pour check that blocks a wrong pour [R-plan-patent].
- Pyrometer temperature logging [R-ametek].
- A fade timer from treatment to last pour [R-fade].
- A pour-temperature window per grade [R-pourtemp].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Pour-temperature window per grade or part** (from 02). The entry turns red outside the window, and a reason is needed. | Must | S | 02 | Partly ("Pouring Temperature") |
| 2 | **Fade-time limit for SG iron:** minutes from treatment (08) to each pour. Warn, and stop at the limit. | Should | S | 08 | No |
| 3 | **Lab-status gate:** warn or block pouring a heat that 09 has on hold or rejected. Record who overrode it. | Must | S | 09 | Partly |
| 4 | **Weight reconciliation per heat:** tapped kg (08) vs poured kg (moulds × poured weight from 02/03) vs pig/spill/return kg. | Must | M | 08, 02, 03 | Yes ("Pouring Reconciliation") |
| 5 | **Ladle tracking:** ladle ID and capacity, preheat temperature, pours per ladle, lining life. | Should | M | 08 | Yes ("Ladle Tracking") |
| 6 | **Mould readiness from 06 and 07:** moulds waiting per pattern and cores set. Pour only what exists. | Should | M | 06, 07 | Partly |
| 7 | **Pouring time per mould (seconds)** against a standard per pattern, for automatic or manual pouring. | Nice | S | 02 | Yes ("Pouring Time") |
| 8 | **Inoculation record:** stream or ladle inoculant type and grams/kg. | Nice | S | 05 | No |
| 9 | **Pour by mould ID or mould batch** (when 06 has it), for traceability to sand tests. | Nice | M | 06 | Partly |
| 10 | **Mobile "pour card":** big buttons per allocation (+1 mould), live temperature entry, offline queue. | Should | M | kit | No |

---

## 11 Shakeout & Recovery

**Today**
- Shakeout schedule from pour records. Casting lots (CL-YYYYMMDD-###), one per pour and part.
- Estimated pieces (from 10) vs recovered and rejected pieces with reasons. A cap: more than moulds × cavities needs a manager's override with a reason.
- Sand recovered (kg), operator, shakeout time.
- Reconciliation and loss by reason, by part and by day. Close/reopen. CSV export.

**What mature systems have.**
- Cooling time before shakeout set by casting mass and grade, not by eye [R-shakeout].
- Casting yield (good casting weight ÷ metal poured) [R-castingsource].
- Plant metrics such as metal per mould and scrap rate [R-beckermann].
- Visual capture of output at the cleaning room [R-fabrico].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Minimum cooling time per pattern or part,** with a "too early" warning (pour end → shakeout). | Should | S | 02, 10 | Partly ("Shakeout Scheduling") |
| 2 | **Runners/risers (returns) weight** recovered per lot, sent to 05 as own returns. | Should | S | 05 | Partly |
| 3 | **Casting yield per lot** = recovered pieces × net weight ÷ poured kg. | Should | S | 02, 10 | No |
| 4 | **Lot labels (QR)** printed at shakeout and carried with the bin to fettling. | Must | S | kit labels | Yes ("Batch Identification") |
| 5 | **Defect codes the same as 14's master** (not free reasons), so the Pareto covers the whole flow. | Must | S | 14 | Yes |
| 6 | **Photos of rejects** and a quick "suspect batch" flag that alerts quality. | Nice | S | Files, 14 | Partly |
| 7 | **Bin and location of the lot** (where it sits waiting for fettling). | Should | S | 16 | Partly |
| 8 | **Recovery trend by pattern and pair group** (estimate vs actual over time). It shows which patterns under-deliver. | Should | S | 03 | Yes ("Recovery Analytics") |
| 9 | **Sand balance** sent to 06 (return sand kg). | Nice | S | 06 | Yes ("Sand Recovery") |

---

## 12 Fettling & Shot Blasting

**Today**
- Fettling records (FT-YYYYMMDD-###) against casting lots: pieces in, cleaned, rejected with reasons.
- Operations (cut-off, grinding, shot blasting, chipping…), shot-blast machine and cycle, operator, workstation, start/end.
- Pieces in ≤ the lot's available pieces. Productivity, rejects by reason. CSV export.

**What mature systems have.**
- Traveller routing with an entry per operation for grinding, welding and HT [R-mc336].
- Rework and repair-weld hours per part [R-mc1894].
- Blast time per casting type [R-blast].
- Cleaning-room cost focus: fettling and cleaning can be about 20% of a small casting's cost [R-shakeout-cost].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Rework loop:** pieces sent back for regrind or repair weld (from 14), tracked as rework and not as new input. | Must | M | 14 | Yes ("Rework Management") |
| 2 | **Standard time per part per operation,** and efficiency = standard ÷ actual minutes, per operator. | Should | M | 02 | Yes ("Productivity Analytics") |
| 3 | **Repair welding record:** welder, procedure (WPS), consumable and location on the casting. Customers often must approve. | Should | M | 14 | No |
| 4 | **Shot-blast batch record:** machine, load kg, cycle minutes, shot added. | Should | S | 18 | Yes |
| 5 | **Surface inspection result** (OK, or back to blast) before the lot leaves. | Should | S | 14 | Yes ("Surface Inspection") |
| 6 | **Piece-rate / contractor counts per operator** for wage calculation (common in Indian fettling shops). | Nice | M | – | No |
| 7 | **Queue view by age:** lots waiting more than N days. | Should | S | 16 | Yes ("Fettling Queue") |
| 8 | **Grinding-wheel and consumable usage** per tonne cleaned. | Nice | S | 05 | No |

---

## 13 Heat Treatment

**Today**
- Treatment batches (TB-YYYYMMDD-###): furnace, cycle recipe (from settings), process, set temperature, soak minutes, cooling.
- Lots loaded with pieces and weight. Status loaded → done or failed, with actual temperature, soak and cooling, start/end and operator.
- Temperature deviation check. Route check from 02 (which parts need HT). Treated pieces per part. CSV export.

**What mature systems have.**
- AMS 2750 pyrometry: sensors, instruments, SAT (system accuracy test: does the furnace read true) and TUS (temperature uniformity survey: is the whole load at the same temperature), by furnace class [R-ams2750], [R-tus-class].
- CQI-9 heat-treat system assessment, an automotive audit checklist [R-cqi9], [R-aiag-cqi9].
- Recipes with curves and tolerances [R-sielco].
- Batch-marked chart records [R-abb].
- Load traced to hardness results [R-wifitalents].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Cycle recipe master** (not only settings): ramp, soak temperature/time, cooling medium, tolerance, linked to grade and part in 02. | Must | M | 02 | Yes ("Cycle Configuration") |
| 2 | **Temperature chart per batch:** upload the recorder or controller file, or log readings every N minutes, with a printable chart. | Should | M | Files | Yes ("Cycle Monitoring") |
| 3 | **Hardness after HT per batch** (sample pieces and readings) with acceptance limits; failed batch → re-treat. | Must | S | 14, 02 | Yes ("Batch Inspection") |
| 4 | **Furnace pyrometry register:** thermocouples, SAT and TUS dates and results, furnace class, overdue block. | Should | M | 18 | No |
| 5 | **Re-treatment loop:** a failed batch's lots go back into a new batch, and the history shows both. | Should | S | – | Partly |
| 6 | **Load weight and furnace capacity check** (kg per batch ≤ furnace load limit), and fuel or kWh per batch. | Should | S | 18 | Partly |
| 7 | **Batch card print** with QR, lots, cycle and signatures. | Should | S | kit print | Yes ("Treatment Reports") |
| 8 | **Quench media checks** (temperature, concentration) for hardening lines. | Nice | S | – | No |
| 9 | **CQI-9 self-assessment checklist** with evidence links. | Nice | M | Files | No |

---

## 14 Quality & NDT

**Today**
- Inspection lots (IL-YYYYMMDD-###) per casting lot and stage (after fettling, after HT, after machining, final).
- Pieces inspected, accepted, rejected and rework. Defect codes (master in settings) and NDT methods with results.
- Suggested disposition. Release by a manager with a four-eyes rule (the releaser is not the recorder). Only released lots count as accepted.
- Route-based pending stages. Pareto, rejection by part and by defect. CSV export.

**What mature systems have.**
- PPAP's 18 elements and APQP (the automotive new-part planning steps) [R-ppap], [R-qone-ppap].
- MSA / gauge R&R (checks that gauges and inspectors measure consistently): under 10% is OK [R-msa].
- Defects coded to the International Atlas of Casting Defects, with Pareto [R-atlas].
- 8D with two root causes (why it happened, why it escaped) [R-8d].
- IATF 16949 traceability and nonconforming-product rules [R-iatf], [R-iatf-gap].
- CQI-27 casting system assessment [R-cqi27].
- NDT staff certified to ISO 9712 or SNT-TC-1A [R-iso9712], [R-snt].
- ERP with 8D, Cp/Cpk and FMEA built in [R-canias].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Inspection plan per part and stage** (from 02's control plan): characteristics, sample size, gauge. The inspector fills readings, not only counts. | Must | M | 02 | Yes ("Quality Plan Master") |
| 2 | **Dimensional and hardness readings** with limits, auto pass/fail, and Cpk per characteristic. | Must | M | 02 | Yes |
| 3 | **Defect Pareto by cause, pattern, heat, moulding hour and shift.** Join 14's defects to 03, 08, 06 and 10 through 16. | Must | M | 16, 03, 06, 08, 10 | Partly ("Quality Analytics") |
| 4 | **8D / CAPA register:** problem, containment, root cause (occur and escape), actions, owner, due date, verification. Linked to complaints and internal defects. | Must | M | 01 | Partly ("Customer Complaints") |
| 5 | **Customer complaints and returns:** complaint → lots and heats affected → 8D → credit note or replacement. | Must | M | 01, 16, 17 | Yes |
| 6 | **NDT report per method** (MPI, UT, RT, DPT): procedure, acceptance standard and level, technician and their certificate level and expiry, images. | Should | M | Files | Yes ("NDT Inspection") |
| 7 | **Hold and quarantine across the suite:** a lot or heat on hold shows red in 10–17 and cannot be dispatched. | Must | M | 16, 17 | Yes |
| 8 | **Cost of poor quality:** rejected kg × cost/kg by stage and cause, per month. | Should | S | 02, costing | No |
| 9 | **Gauge register and MSA:** gauges, calibration due, gauge R&R study results. | Should | M | 18 | No |
| 10 | **PPAP and first-article inspection** pack per part (with 02). | Should | M | 02, Files | No |
| 11 | **Concession / deviation** (customer-approved use of a nonconforming lot), with an expiry. | Should | S | 01 | Partly |
| 12 | **CQI-27 / IATF self-audit checklists** with evidence. | Nice | M | Files | No |
| 13 | **Inspection report and certificate print** (inspection report, dimensional report). | Must | S | kit print | Partly |

---

## 15 Machining & Outsourcing

**Today**
- Machining jobs (MJ-YYYYMMDD-###) against casting lots: in-house (machine, operation, operator) or outsourced (vendor, challan number, sent / expected / received dates).
- Pieces in, received, machined OK, rejected with reason, rate.
- Availability check against the lot's accepted or treated pieces. Overdue jobs, vendor stats. CSV export.

**What mature systems have.**
- GST job-work challan under Rule 45/55, return deadline (1 year for inputs), ITC-04 return [R-rule45], [R-gstcouncil], [R-itc04].
- E-way bill for inter-state job work [R-ewb-limit].
- Subcontract step in the routing with vendor cost and lead time [R-acumatica].
- Routings with setup and run times [R-erpfocus].
- Vendor scorecard [R-qualitymag].
- Tool life by part count [R-toollife].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Printable job-work delivery challan** (Rule 55 fields: GSTIN, HSN, qty, value, purpose) with its own number series. | Must | S | 02 | Partly ("Material Movement") |
| 2 | **ITC-04 data export** (challans sent and received in the period) and an alert at 1 year without return. | Should | M | – | No |
| 3 | **Operation routing per part:** operation sequence, machine type, setup and cycle time; a job moves through operations. | Should | M | 02 | Yes ("Process Routing") |
| 4 | **Vendor master and rating:** rate per part/operation, on-time %, rejection %, pieces at vendor (stock at vendor). | Must | M | – | Yes ("Vendor Management") |
| 5 | **Machining rejection split:** casting defect found in machining (charged back to foundry quality, 14) vs machining fault. | Must | S | 14 | Partly |
| 6 | **Machine schedule** (load per machine per day). | Nice | M | 04 | Yes |
| 7 | **Tool life register:** tool, pieces per edge, change log, cost. | Nice | M | – | Yes ("Tool Management") |
| 8 | **Cost per component:** in-house (machine-hour rate × time) and outsourced (rate × pieces + freight). | Should | S | – | Yes ("Cost Tracking") |
| 9 | **Post-machining dimensional report** linked to 14's inspection plan. | Should | S | 14 | Yes |
| 10 | **E-way bill data for outbound job-work** when inter-state or over the limit. | Should | S | 17 | No |

---

## 16 WIP & Traceability

**Today**
- Owns no records. Reads 10, 11, 12, 13, 14, 15 and 17, and keeps a cache.
- WIP by stage, genealogy (backward and forward) for any lot, search, dispatches of a part.
- Notes and "on watch" marks on lots. CSV export.

**What mature systems have.**
- IATF 8.5.2.1: traceability at least to the manufactured lot, fast enough to answer a customer quickly [R-iatf].
- Heat-wise and single-piece traceability to chemistry and certificate [R-icast].
- Without casting-level IDs, defects can't be tied back to sand, chemistry or pour [R-springer-trace].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Extend genealogy upstream:** heat → charge materials and stores batches (05, 08), lab results (09), moulding hour and sand test (06), cores (07). | Must | M | 05, 06, 07, 08, 09 | Yes ("Genealogy") |
| 2 | **Recall / "where did this heat go?" report:** every customer, dispatch and invoice that got pieces of a heat, in one click, exportable. | Must | S | 17, 01 | Yes ("Heat Traceability") |
| 3 | **WIP ageing and bottleneck view:** pieces and kg per stage by age band, and the stage with the biggest queue. | Should | S | – | Yes ("WIP Analytics") |
| 4 | **Loss reconciliation per stage:** estimate → recovered → cleaned → accepted → dispatched, per part per month, with loss %. | Must | M | – | Yes ("Loss Reconciliation") |
| 5 | **Hold management view:** all holds across apps, with who and why, and a release link. | Should | S | 09, 14 | Yes ("Hold Management") |
| 6 | **Physical location / bin tracking** by scanning (needs labels). | Should | M | kit labels | Yes ("Location Tracking") |
| 7 | **WIP value** (pieces × cost to that stage). | Nice | M | costing | No |
| 8 | **Scan a QR to open the lot's history** on a phone. | Should | S | kit labels | No |
| 9 | **Push data instead of only pulling:** change events, so WIP is live and not a periodic refresh. | Nice | L | all | Yes (event bus) |

---

## 17 Finished Goods & Dispatch

**Today**
- FG lots (FG-YYYYMMDD-###) received from released inspection lots, with location and bin. FG events.
- Stock adjustments with approval.
- Dispatch notes (DN-YYYY-####): customer, ship-to, vehicle, LR number, transporter, invoice number and date.
- Lines against order lines (from 01), FIFO lot picks. Printable packing list. Ready vs ordered. CSV export.

**What mature systems have.**
- GST e-invoice with IRN (invoice reference number) and QR code, which is due within 30 days for turnover of ₹10 crore and above [R-einv30], [R-einv].
- E-way bill Part A/B above ₹50,000 [R-ewb].
- Delivery challan under Rule 55 [R-rule55].
- ASN on OEM portals [R-asn], with alerts for late ASNs [R-ey].
- Returnable bin float tracking [R-klt], [R-shipsy].
- Weight ↔ piece conversion [R-unitop].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Tax invoice / delivery challan data and print:** HSN, rate, taxable value, CGST/SGST/IGST, net weight, pieces. Either hand it to the client's accounting software (Tally export) or make the invoice here. | Must | L | 01, 02 | Yes ("Dispatch Documentation") |
| 2 | **E-invoice and e-way bill:** export in the government JSON format, or call a GST provider (GSP) API. Store the IRN, QR, e-way bill number and validity on the dispatch. | Must | M | 01, 02 | Partly |
| 3 | **MTC attached to each dispatch,** one per heat shipped. | Must | M | 09, 13, 14 | Partly |
| 4 | **Packing standard per part and customer** (pieces per bin, bin type, labels), checked at picking. Pack labels with QR and customer part number. | Should | M | 02, 01 | Yes ("Packing Management") |
| 5 | **ASN export** for OEM portals (CSV or EDI) after dispatch. | Should | M | 01 | No |
| 6 | **Returnable packaging (bin) ledger** per customer. | Nice | M | 01 | No |
| 7 | **Dispatch planning:** what ships this week by customer and schedule, with shortfalls. | Should | M | 01, 04, 16 | Yes ("Dispatch Planning") |
| 8 | **Returns from customer:** goods return note → quality (14) → rework, scrap or credit. | Must | M | 14, 01 | Yes ("Returns Management") |
| 9 | **Physical stock count of FG** (count sheet → approved adjustment). | Should | S | – | Yes ("Stock Reconciliation") |
| 10 | **Delivery performance:** on-time in full (OTIF) per customer, by schedule date vs dispatch date. | Should | S | 01 | Yes ("Dispatch Analytics") |
| 11 | **Proof of delivery:** a photo of the signed challan or LR, and the delivered date. | Nice | S | Files | Yes ("Shipment Tracking") |
| 12 | **Stock reservation** of FG lots against an order line before dispatch. | Should | S | 01 | Yes ("Stock Reservation") |

---

## 18 Maintenance & Utilities

**Today**
- Asset register (AS-####): type, location, make, model, serial, criticality, status, running hours log.
- Breakdowns (BD-YYYY-####): start/end, minutes, cause, action, spares.
- PM plans by days or hours with checklists → work orders (WO-YYYY-####): due, findings, time spent.
- Reliability: MTBF (average time between breakdowns), MTTR (average time to repair), availability per asset.
- Utility meters (power, water, air, gas) with daily readings, multiplier and reset. Consumption per day and per unit (per mould from 06, per heat from 08). CSV export.

**What mature systems have.**
- PM by calendar, run hours, cycle counts or condition, with spares and reorder alerts [R-siemens-cmms], [R-emaint].
- MTBF/MTTR [R-oxmaint].
- Maximum-demand (kVA) management in melting [R-aceee], [R-maxdemand].
- kWh per tonne by heat [R-fp-energy].
- Compressed-air leaks (about 10% of foundry energy; aim for under 10% loss) [R-doe-air], [R-mc-air].
- Gauge calibration alerts [R-ifactory].

| # | Gap | Priority | Effort | Needs data from | In plan? |
|---|---|---|---|---|---|
| 1 | **Spare parts inventory:** spares master, min stock, issue against a work order, cost. Either here or as a category in 05. | Must | M | 05 | Yes ("Spare Parts Inventory") |
| 2 | **PM by count:** moulds made (06), heats or tonnes (08), shots (07), not only by days and hours. | Should | S | 06, 07, 08 | Partly |
| 3 | **kWh per tonne of liquid metal** (needs 08 tonnage), and kWh per good tonne shipped. | Must | S | 08, 17 | Yes ("Energy Analytics") |
| 4 | **Maximum demand (kVA) and power factor** log per day/month, against the contracted demand, with a penalty warning. | Should | S | – | No |
| 5 | **Calibration management** for all instruments (pyrometers, gauges, scales, thermocouples), used by 09, 13 and 14. | Should | M | 09, 13, 14 | Yes ("Calibration Management") |
| 6 | **Breakdowns raised from 06 and 08 stoppages** automatically (one list, not two). | Should | M | 06, 08 | Partly ("Downtime Tracking") |
| 7 | **Furnace-specific maintenance:** coil inspections, cooling-water flow and temperature, earth-leak tests, linked to lining campaigns. | Should | M | 08 | No |
| 8 | **Maintenance cost per asset** (spares + labour + outside service) per month. | Should | S | 05 | Partly |
| 9 | **Live meter reading** (Modbus/IoT gateway) instead of typed readings. | Nice | L | – | Partly ("Utility Monitoring") |
| 10 | **Statutory checks register:** crane load tests, pressure vessels, fire, electrical safety, with due dates. | Should | S | Files | No |
| 11 | **Compressed-air leak tags** (photo, location, fixed date). | Nice | S | Files | No |

---

## Cross-cutting gaps (installing at any foundry)

These sit in the shared kit, or in the suite around the apps, so one piece of work helps all 18.

| # | Gap | What it means | Priority | Effort | Apps | In plan? |
|---|---|---|---|---|---|---|
| C1 | **Onboarding / setup wizard** | First-run steps: plant details, time zone, day start, shifts and breaks, units, departments, then each app's masters in order (grades → parts → patterns → furnaces → machines → customers → suppliers). A checklist shows what is still empty. | Must | L | All | No |
| C2 | **Master-data import templates** | One Excel template per master (parts, grades with chemistry, patterns and layouts, core boxes, customers, suppliers, materials, assets, meters, defect codes). Each has a check step with row errors, like 01's CSV import. Today only 01, 02 and 04 import. | Must | M | 02, 03, 05, 07, 08, 14, 18 | Partly |
| C3 | **Remove hard-coding in 06 and 08** | Furnaces F1–F4 and their sections, lining every 55 heats and patching every 15, a breakdown list from one plant, 07:00 day start, 24 hourly slots. All become settings. | Must | M | 06, 08 | – |
| C4 | **Move 06 and 08 onto the kit** | The same login, roles, signed audit log, settings screen and change control as the other 16. Today they use separate user/role tables. | Must | L | 06, 08 | Yes (common identity) |
| C5 | **Units** | kg / tonne display, °C / °F, and a decimal and date format setting. Store kg and °C internally. | Should | S | All | No |
| C6 | **Shift calendar** | One plant calendar (shifts, breaks, week-offs, holidays) read by every app. Today 06 and 08 have their own lunch slots and week-offs. | Must | M | All | No |
| C7 | **Multi-plant** | A plant ID on records and masters, a plant switcher, and group dashboards across plants. | Should | L | All | No |
| C8 | **Barcode / QR labels and scanning** | Label templates (lot, FG lot, core batch, material batch, pattern, asset). Phone-camera or handheld-scanner input on every "pick a lot" field. | Must | M | 03, 05, 07, 11–18 | No |
| C9 | **Printable documents** | One print engine with the letterhead: heat sheet, moulding shift report, job/route card, MTC, HT batch card, inspection report, delivery challan, packing list, gate pass. | Must | M | 06, 08, 09, 13, 14, 15, 17 | Partly |
| C10 | **Offline / mobile shop-floor entry** | Large touch targets, Hindi labels, an offline queue that syncs later, and install as a phone app (06 has an install button). | Should | L | 06, 08, 10, 11, 12, 13 | No |
| C11 | **Notifications** | One rules engine (in-app, email, WhatsApp) based on 06's escalation, with per-user subscriptions and quiet hours. | Should | M | All | Yes |
| C12 | **Documents and media per record** | A Files panel on every record (drawings, photos, certificates, reports), using the suite's new Files app. | Should | M | All | Yes |
| C13 | **Costing per casting** | Metal (charge cost ÷ yield, plus melt loss), sand and cores per mould, energy (kWh × tariff), labour (minutes × rate per stage), overhead per kg, outsourcing. Compare against price per kg in 01. | Should | L | 01, 02, 05–08, 10, 12, 15, 18 | Partly |
| C14 | **OEE** | Availability × performance × quality for moulding lines, furnaces, core shooters, shot blasters and machining. Uses stoppage data in 06/08/18. | Should | M | 06, 07, 08, 12, 15, 18 | Partly |
| C15 | **Backups and restore** | A scheduled backup per app database, a test restore, and an export of everything to Excel for the client. The suite's live-data safety work covers part of this, but there is nothing per app here. | Must | M | All | No |
| C16 | **Audit and approval matrix** | One screen: who approves what, by value or role, for each app's approve permission (orders, POs, stock adjustments, heat release, quality release). Plus a combined audit search across apps. | Should | M | All | Yes (OMEGA) |
| C17 | **Language** | A Hindi (and later Punjabi, Marathi, Tamil, Gujarati) text pack for shop-floor screens; English for office screens. | Should | M | All | No |
| C18 | **Licensing** | Per-app licence key and seat count, checked by the suite, so a client can buy 6 of the 18 apps. Ties in with the suite's productization plan. | Must | M | All | No |
| C19 | **Accounting export** | Tally / ERP export of sales invoices, purchases (GRN) and job-work challans, so the foundry doesn't type them twice. | Should | M | 05, 15, 17 | No |
| C20 | **Data history at go-live** | 01's "backdated entry" setting for every app, so the last 1–3 months can be loaded for trends. | Nice | S | All | No |

---

## Sources

The web research used search and vendor pages. Many figures come from vendor or trade-magazine articles. Standards text (AMS 2750, CQI-9, CQI-27, IATF 16949, ISO 9712) is paywalled, so check any number against the current edition before putting it in a client document.

**Melting and energy**
- [R-optimix] https://www.trustradius.com/products/optimix/details
- [R-foundrymag-ccm] https://www.foundrymag.com/new-products/erp-adds-search-function-costing-module
- [R-chargeminder] https://www.foundrymag.com/melt-pour/article/21213642/create-edit-store-and-retrieve-multiple-charge-recipes-with-the-new-chargeminder-system-inductotherm
- [R-recovery] https://cdn.sfsa.org/wp-content/uploads/2025/01/2024-Magotteax-Cory.pdf
- [R-doe] https://www.energy.gov/sites/default/files/2013/11/f4/doebestpractice_052804.pdf
- [R-junker] https://www.foundrymag.com/melt-pour/media-gallery/55141301/techniques-for-conserving-induction-melting-energy-otto-junker-gmbh-and-init-inuatek-a-s
- [R-fp-energy] https://foundry-planet.com/d/saving-energy-when-melting-metals-in-induction-furnaces-through-practical-measures-and-by-analyzing-digital-melting-process-data
- [R-meltloss] https://fr.slideshare.net/NFTN/practical-applications-of-improving-energy-efficiency-in-foundries
- [R-lining1] https://www.foundrymag.com/melt-pour/article/21927432/long-lining-life-and-long-coil-life-go-hand-in-hand
- [R-lining2] https://www.foundrymag.com/melt-pour/article/21931780/maximizing-lining-life-and-coil-life
- [R-mg] https://link.springer.com/doi/10.1007/s11661-017-4315-3

**Sand, moulding and cores**
- [R-mc372] https://moderncasting.com/node/372
- [R-mc387] https://www.moderncasting.com/node/387
- [R-mc3131] https://www.moderncasting.com/node/3131
- [R-hartley] https://www.simpsongroup.com/equipment/sand-preparation/hartley-online-control-system/
- [R-newsand] https://www.foundrymag.com/molds-cores/article/21928600/optimizing-new-sand-and-core-sand-additions-in-foundry-green-sand-systems
- [R-p2sand] https://p2infohouse.org/ref/23/22782.pdf
- [R-mc2981] https://www.moderncasting.com/node/2981
- [R-disamac] https://disagroup.com/mac
- [R-monitizer] https://www.disagroup.com/monitizer/
- [R-synchro] https://fr.slideshare.net/victoriajsmith/synchro-erp-scheduling-for-casting-manufacturers-26093987
- [R-core-tensile] https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/6365646
- [R-core-humidity] https://link.springer.com/content/pdf/10.1007/s40962-021-00628-1.pdf
- [R-core-scratch] https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/3968828
- [R-core-benchlife] https://journals.pan.pl//Content/126007/PDF/AFE%201_2023_10_final.pdf
- [R-core-gas] https://mdpi-res.com/d_attachment/applsci/applsci-15-12256/article_deploy/applsci-15-12256-v2.pdf

**Pouring, shakeout and cleaning**
- [R-monitizer2] https://foundrymag.com/melt-pour/article/55239797/efficient-automation-for-data-driven-foundries-disa-monitizer
- [R-ladle-patent] https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11097339
- [R-plan-patent] https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11717885
- [R-ametek] https://www.ametek-land.com/pressreleases/blog/2023/november/ensuring-quality-and-control-in-auto-pour-processes-for-foundry-castings
- [R-fade] https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/7357826
- [R-pourtemp] https://senkyo.co.jp/shishido/wfc2016/pdf/O-12.pdf
- [R-shakeout] https://www.foundrymag.com/shakeout/article/21928782/reexamining-shakeout-to-control-time-temperature
- [R-castingsource] https://www.castingsource.com/node/1766
- [R-beckermann] https://beckermann.lab.uiowa.edu/sites/beckermann.lab.uiowa.edu/files/2023-10/1997-3.5%20The%20Current%20State%20of%20Casting%20Yield.pdf
- [R-shakeout-cost] https://www.foundrymag.com/issues-and-ideas/article/21927379/streamline-shakeout-and-lower-finishing-costs
- [R-blast] https://www.foundrymag.com/feature/considerations-when-selecting-casting-cleaning-equipment
- [R-mc336] https://www.moderncasting.com/node/336
- [R-mc1894] https://www.moderncasting.com/node/1894
- [R-fabrico] https://www.fabrico.io/bg/blog/computer-vision-for-foundries/
- [R-springer-trace] https://link.springer.com/doi/10.1007/s40962-023-01080-z

**Lab and heat treatment**
- [R-oxsas] https://assets.thermofisher.com/TFS-Assets/MSD/Specification-Sheets/XO-PS41083-oxsas-software-option-charge-correction.pdf
- [R-hitachi] https://hha.hitachi-hightech.com/en/blogs-events/blogs/2019/04/15/charge-correction-without-the-complication/
- [R-bruker] https://www.bruker.com/products/x-ray-diffraction-and-elemental-analysis/optical-emission-spectrometry/oes-software.html
- [R-thermal] https://link.springer.com/article/10.1007/s40962-022-00799-5
- [R-e2567] https://store.astm.org/e2567-16a.html
- [R-a536] https://cdn.standards.iteh.ai/samples/88799/1ff80d2ba3564f1c8409aa4b97070373/ASTM-A536-84-2014-.pdf
- [R-en10204] https://app.aws.org/forum/topic_show.pl?pid=155723
- [R-palmer] https://www.automationworld.com/products/data/article/13318213/palmer-foundry-applies-quality-analytics-to-its-business
- [R-17025] https://blog.ansi.org/anab/in-house-calibrations-accredited-testing-labs/
- [R-ams2750] https://blog.beamex.com/ams2750e-heat-treatment-standard-and-calibration
- [R-tus-class] https://www.slideshare.net/slideshow/understanding-ams2750e-intermediate-v2/62776492
- [R-cqi9] https://www.heattreattoday.com/?p=26787
- [R-aiag-cqi9] https://www.aiag.org/collaboration-hub/quality-groups/heat-treat-system-assessment
- [R-sielco] https://sielcosistemi.com/en/company/case-history/17/quality-control-in-metal-heat-treatment
- [R-abb] https://library.e.abb.com/public/56c86a7eec1b489eb7e59fe99b239469/AN_RandC_004-EN%20Rev.%20B.pdf
- [R-wifitalents] https://wifitalents.com/best/heat-treating-software/

**Quality**
- [R-ppap] https://www.Wikipedia.org/wiki/Production_Part_Approval_Process
- [R-qone-ppap] https://quality-one.com/ppap/
- [R-msa] https://www.spcforexcel.com/knowledge/measurement-systems-analysis/acceptance-criteria-for-MSA
- [R-atlas] https://journals.pan.pl//Content/114678/PDF/AFE%201_2020_10.pdf
- [R-8d] https://www.siemens.com/en-us/technology/8d-report/
- [R-iatf] https://www.dnv.com/siteassets/images/pdf-documents/iatf-2009-to-2016-comparison-matrix.pdf
- [R-iatf-gap] https://quality-one.com/wp-content/uploads/2016/10/IATF-16949-Gap-Assessment-Checklist.pdf
- [R-cqi27] https://aiag.org/quality/special-process-assessments/casting
- [R-iso9712] https://www.iso.org/standard/75614.html
- [R-snt] https://asnt.org/certification

**Machining, job work and Indian tax**
- [R-rule45] https://gstzen.in/a/conditions-and-restrictions-in-respect-of-inputs-and-capital-goods-sent-to-the-job-worker-cgst-rule-45.html
- [R-gstcouncil] https://www.gstcouncil.gov.in/sites/default/files/e-version-gst-flyers/Job_Work.pdf
- [R-itc04] https://cleartax.in/s/gst-inputcredit-job
- [R-ewb-limit] https://www.taxmann.com/post/blog/e-way-bill-limit
- [R-acumatica] https://erpsoftwareblog.com/cloud/2026/10/manage-manufacturing-subcontract-costs-in-acumatica/
- [R-erpfocus] https://www.erpfocus.com/managing-routings-erp-1592.html
- [R-qualitymag] https://www.qualitymag.com/articles/97319-make-a-quality-part-on-time-every-time-with-erp-software
- [R-toollife] https://www.fabrico.io/blog/cnc-tool-life-stops/
- [R-einv30] https://www.mahagst.gov.in/public/uploads/gstnadvisory/1760531580_293%20Advisory%20Time%20Limit%20for%20Reporting%20e%20Invoice%20on%20the%20IRP%20Portal%20%20Lowering%20of%20Threshold%20to%20AATO%2010%20Crores%20and%20Above.pdf
- [R-einv] https://www.cleartax.in/s/e-invoicing-gst
- [R-ewb] https://www.taxmann.com/post/blog/e-way-bill-rules
- [R-rule55] https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule55_v1.00.html
- [R-asn] https://www.terra-insight.com/insights/bosch-supplyon-portal-asn-reconciliation-india/
- [R-ey] https://www.ey.com/en_in/services/consulting/asterisk-digital-platform/automotive
- [R-klt] https://www.terra-insight.com/tools/klt-bin-float-tracker/
- [R-shipsy] https://shipsy.ai/insights/automotive-oem-returnable-packaging
- [R-43b] https://tallysolutions.com/accounting/section-43b-h-msme-payment-rules-compliance/
- [R-surcharge] https://castingsource.com/node/806
- [R-pigiron] https://fastmarkets.com/insights/proposal-to-adjust-fastmarkets-foundry-pig-iron-assessment

**Maintenance and utilities**
- [R-siemens-cmms] https://www.assetmanagement.siemens.com/en-au/learning-center/what-cmms-comprehensive-overview-cmms-systems-software
- [R-emaint] https://www.g2.com/products/emaint-cmms/features
- [R-oxmaint] https://oxmaint.com/article/computerized-maintenance-management-system-what-is-cmms
- [R-aceee] https://www.aceee.org/files/proceedings/2001/data/papers/SS01_Panel1_Paper25.pdf
- [R-maxdemand] https://www.foundrymag.com/melt-pour/article/21928210/maximizing-melting-at-the-lowest-power-demand
- [R-doe-air] https://betterbuildingssolutioncenter.energy.gov/showcase-projects/waupaca-foundry-inc-plant-1-compressed-air-system-optimization/printpdf
- [R-mc-air] https://moderncasting.com/node/1000
- [R-ifactory] https://ifactoryapp.com/industries/manufacturing-plant/gauge-calibration-management-manufacturing

**Foundry ERP/MES products (feature lists)**
- [R-ramco] https://www.ramco.com/blog/erp/erp-solution-for-foundries
- [R-vasy] https://vasy.ai/erp-solution-casting-foundry-industry
- [R-icast] https://saasrat.com/products/icast-erp-foundry
- [R-unitop] https://www.gob.de/en/unitop-business-solutions/unitop-industry/foundries
- [R-canias] https://canias.com/en/sectoral-solutions/foundry-industry
- [R-emergys] https://www.emergys.com/enterprise-solutions/sap/foundrysmart/

None of the vendor pages showed onboarding templates, multi-plant features, MSME 43B(h) tracking or ITC-04 generation. Those are chances for this pack to stand out, not only gaps.
