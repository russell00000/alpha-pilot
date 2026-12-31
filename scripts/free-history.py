"""Local research only. Read downloaded files described in free-history.md.
No network, credentials or database access. Print a normalized JSON panel.
"""
import csv
import datetime as dt
import json
import math
import re
import statistics
import sys
from pathlib import Path

import duckdb

SYMBOLS = ("AAPL", "GOOGL", "META", "MSFT", "AMZN", "TSLA")
# Month ends approximate issuer fiscal calendars, including 52/53-week years.
ENDS = dict(AAPL=9, MSFT=6, META=12, GOOGL=12, AMZN=12, TSLA=12,
            NVDA=1, AVGO=10, ADBE=11, CRM=1, ORCL=5, NFLX=12, WMT=1, COST=8)


def opinions(path, origin, days=90):
    # Use only a brokerage's newest report in the window; never revive
    # an older target after a report with a blank price or an ambiguity.
    brokers = {}
    with path.open(encoding="utf-8-sig") as stream:
        for row in csv.DictReader(stream):
            stamp = dt.datetime.strptime(row["DATE"], "%m/%d/%Y").date()
            if not 0 < (origin-stamp).days <= days:
                continue
            firm = " ".join(row["BROKERAGE"].split(" - ")[0].lower().split())
            if not firm:
                continue
            field = row["PRICE TARGET"].strip().split("➝")[-1].strip().replace(",", "")
            value = float(field[1:]) if re.fullmatch(r"\$\d+(?:\.\d+)?", field) else None
            brokers.setdefault(firm, {}).setdefault(stamp, set()).add(value)
    usable = []
    for history in brokers.values():
        prices = history[max(history)]
        if len(prices) == 1:
            value = next(iter(prices))
            if value and value > 0 and math.isfinite(value):
                usable.append(value)
    if len(usable) < 3:
        return None
    return dict(mean=statistics.mean(usable), count=len(usable), low=min(usable), high=max(usable))


def close_pair(path, ticker, snapshot, origin, start):
    data = json.loads(path.read_text())["chart"]["result"][0]
    if data["meta"]["symbol"] != ticker or data["meta"]["currency"] != "USD":
        raise ValueError("Wrong listing or currency")
    def day(ts):
        return dt.datetime.fromtimestamp(ts, dt.timezone.utc).date()
    prices = {day(t): v for t,v in zip(data["timestamp"],data["indicators"]["quote"][0]["close"],strict=True)}
    if abs(prices[snapshot]/start-1) > .005:
        raise ValueError("Split basis or listing mismatch on " + ticker)
    due = origin.replace(year=origin.year+1)
    end = min(d for d in prices if d>=due)
    if (end-due).days > 5 or not prices[end] or prices[end]<=0:
        raise ValueError("Missing closing price")
    return {"actual": prices[end], "closeDate": str(end)}


def read_panel(root):
    db = duckdb.connect()
    for name, path in [('eps','earnings-estimate'),('sales','revenue-estimate'),('quotes','timeseries-daily')]:
        for tag,day in [('feb-', '2024-02-26'), ('', '2024-03-11')]:
            db.read_parquet(str(root/(tag+path+'.parquet'))).filter("date='"+day+"'").create_view(name+day[5:7])
        db.execute(f"create view {name} as select * from {name}02 union all select * from {name}03")
    rows = db.execute("""
      select symbol, date, e.current_year,e.next_year,q.close,
        e.avg_estimate_current_year,e.avg_estimate_next_year,
        s.avg_estimate_current_year,s.avg_estimate_next_year
      from eps e join sales s using(symbol,date) join quotes q using(symbol,date)
      where date in ('2024-02-26','2024-03-11') and e.current_year=s.current_year
        and e.next_year=s.next_year and e.next_year=e.current_year+1
        and least(e.no_of_analysts_current_year,e.no_of_analysts_next_year,
                  s.no_of_analysts_current_year,s.no_of_analysts_next_year)>=3
      order by date, symbol""").fetchall()
    panel = {}
    for sym, date, fy0, fy1, price, e0, e1, r0, r1 in rows:
        if sym not in ENDS or (sym=="WMT" and date=="2024-02-26"):
            continue  # Split day WMT estimates still use the old share basis.
        def end(year):
            m = ENDS[sym]
            return str(dt.date(year+(m==12),m%12+1,1)-dt.timedelta(days=1))
        def dollars(value):
            return float(value[:-1])*{"M":1e6,"B":1e9,"T":1e12}[value[-1]]
        # The archives were uploaded before the next US market open.
        snapshot=dt.date.fromisoformat(date)
        origin=snapshot+dt.timedelta(days=1)
        bucket = panel.setdefault(str(origin), {"forecasts":[], "outcomes":{}})
        if any(x['ticker']==sym for x in bucket['forecasts']):
            raise ValueError("Duplicate forecast")
        bucket["forecasts"].append(dict(ticker=sym, price=price, fy0=end(fy0), fy1=end(fy1),
            eps0=e0, eps1=e1, sales0=dollars(r0), sales1=dollars(r1),
            ev=None, marketCap=None, ebitda=None, revenue=None, fcf=None))
        if sym in SYMBOLS:
            bucket["outcomes"][sym] = dict(**close_pair(root/(sym+".json"), sym, snapshot, origin, price),
                analyst=opinions(root/(sym+".csv"),origin),
                shorter=opinions(root/(sym+".csv"),origin,60))
    return panel


if __name__ == "__main__":
    print(json.dumps(read_panel(Path(sys.argv[1])),allow_nan=False))
