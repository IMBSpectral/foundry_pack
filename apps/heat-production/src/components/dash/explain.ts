export interface Explain {
  what: string;
  read: string;
  source: string;
  click: string;
}

const SRC = "Hourly heat log (Entry tab): furnace, heat code, part number, heats, reason";

export const EXPLAIN: Record<string, Explain> = {
  "Daily heats per furnace": { what: "Heats each furnace made on every day of the month.", read: "One line per furnace. A dip means that furnace was down (patching or lining) or short of target.", source: SRC, click: "Click a point to open that furnace's entries for that day. Click the legend to hide a line." },
  "Furnace × day heatmap": { what: "Heats per furnace per day as a colour grid.", read: "Darker cells mean more heats. Blank or pale cells show standby or maintenance days.", source: `${SRC}. Max about 24 heats per furnace per day.`, click: "Click a cell for that furnace and day." },
  "Lining and patching timeline": { what: "When each furnace was stopped for maintenance.", read: "Each bar spans the downtime. Patching takes 4 to 5 hours, lining 16 to 24 hours.", source: "Maintenance records on the Furnace status tab.", click: "Click a bar for start, end, duration and heats made before it." },
  "Heats made before each patching / lining": { what: "How many heats a furnace made before each maintenance.", read: "Bars are actual heats. The line is the limit: 15 for patching, 55 for lining. Bars above the line mean maintenance was late.", source: "Heat log plus maintenance records. Alerts start at 10 (patching) and 50 (lining).", click: "Click a bar to see that furnace's heats in that cycle." },
  "Furnace pairs used": { what: "Which two furnaces ran together and what they produced.", read: "F1 or F2 pairs with F3 or F4. F3 and F4 never run together. Longer bars mean the pair ran more hours.", source: SRC, click: "Click a bar for the hours that pair ran." },
  "Heat → part number → customer map": { what: "The flow of heats from furnace to part number to customer.", read: "Ribbon width is the number of heats. Follow a ribbon left to right to trace a heat to its customer, or right to left to trace back.", source: `${SRC}. Part and customer come from the part master.`, click: "Click a furnace, part or customer to select it and filter the analytics below. Click a ribbon to open its entries." },
  "Daily heats for this selection": { what: "Daily heats for the furnace, part or customer chosen in the map.", read: "Bars are stacked by furnace so you can see who supplied the selection each day.", source: `${SRC}, filtered by the map selection.`, click: "Click a bar to open that day's entries." },
  "Heats per day by furnace": { what: "Total heats per day, split by furnace.", read: "Bar height is the daily total. Each colour is a furnace.", source: SRC, click: "Click a segment for that furnace and day. Click the legend to hide a furnace." },
  "Cumulative heats vs target": { what: "Running total of heats against the target.", read: "A line above the target means ahead of plan. A widening gap means falling behind.", source: `${SRC}. Target is 2 heats an hour.`, click: "Click a point to open that day." },
  "Share by furnace": { what: "Each furnace's share of all heats.", read: "A bigger slice means more of the month's heats came from that furnace.", source: SRC, click: "Click a slice for that furnace's entries." },
  "Heats by part number": { what: "Heats made for each part number.", read: "Longer bars mean higher volume. The top parts drive most furnace time.", source: `${SRC}. Part names come from the part master.`, click: "Click a bar to see its heats, furnaces and customer." },
  "Heats by customer": { what: "Heats grouped by the customer who owns the part.", read: "Shows which customers use most of the melting capacity.", source: `${SRC}, mapped part to customer.`, click: "Click a bar for that customer's heats." },
  "Heats by hour of day": { what: "Heats and achievement for each hour of the production day.", read: "Bars are heats. The line is achievement against target in percent. Low hours show recurring problems such as shift change.", source: SRC, click: "Click a bar to see every entry at that hour." },
  "Day × hour heatmap": { what: "Heats for every day and hour.", read: "Each cell is the heats made in that hour, max 2. Pale cells are shortfalls.", source: SRC, click: "Click a cell for its entries." },
  "Reasons for shortfall (Pareto)": { what: "Heats lost, grouped by the reason given in the log.", read: "Bars are sorted largest first. The line is the cumulative percent, so the first few bars usually cause most of the loss.", source: "Reasons entered when heats were below target.", click: "Click a bar to see those entries." },
  "Reason by furnace": { what: "Which furnace lost heats for which reason.", read: "Each bar is a furnace, split by reason. Use it to spot a furnace with a repeated problem.", source: "Reasons entered when heats were below target.", click: "Click a segment for that furnace and reason." },
  "Daily loss by reason": { what: "Lost heats per day, split by reason.", read: "Tall bars are bad days. The colour shows what caused them.", source: "Reasons entered when heats were below target.", click: "Click a segment for that day and reason." },
};
