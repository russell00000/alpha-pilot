// Offline coverage audit. No target inference from screener ratios.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [folder, output] = process.argv.slice(2);
if (!folder || !output) throw Error("Usage: node scripts/stock-coverage.mjs snapshot-folder output.csv");
const read = name => JSON.parse(readFileSync(join(folder, name + ".json"), "utf8"));
const index = (rows, key="symbol") => {
  const result = new Map();
  for (const row of rows) {
    if (!row[key] || result.has(row[key])) throw Error("Missing or duplicate identifier " + row[key]);
    result.set(row[key], row);
  }
  return result;
};
const universe = index(read("securities_universe").filter(x=>x.is_active && x.asset_type==="stock"));
const prices=index(read("technicals")), fundamentals=index(read("fundamentals")), forecasts=index(read("f54"),"ticker");
const header=["symbol","positive_price","positive_market_cap","sector_present","positive_forward_pe","local_annual_forecast_record"];
const rows=[];
const positive = x=>Number.isFinite(x)&&x>0;
for(const symbol of [...universe.keys()].sort()){
  if(!/^[A-Za-z0-9][A-Za-z0-9.\-]*$/.test(symbol)) throw Error("Invalid symbol " + symbol);
  const quote=prices.get(symbol), f=fundamentals.get(symbol);
  rows.push([symbol,positive(quote?.price),positive(quote?.market_cap),Boolean(f?.sector),positive(f?.forward_pe),forecasts.has(symbol)]);
}
writeFileSync(output,[header,...rows].map(row=>row.join(",")).join("\n")+"\n");
console.log("Active stocks",rows.length);
header.slice(1).forEach((key,i)=>console.log(key,rows.filter(row=>row[i+1]).length));
