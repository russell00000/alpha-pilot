"""Assess the public speb 2026 archive locally. No forecasts enter production."""
import collections
import json
import sys
from pathlib import Path
import duckdb


def coverage(root, industries):
    db=duckdb.connect()
    for name, table in (("t","targets"),("v","stock_valuation_snapshot"),("e","stock_earnings_estimates")):
        db.read_parquet(str(root/(table+".parquet"))).create_view(name)
    rows=db.execute("""
      select symbol, report_date, v.forward_pe, t.mean, t.current, v.current_price
      from t join v using(symbol,report_date) join e using(symbol,report_date)
      where t.mean>0 and t.low>0 and t.low<=t.mean and t.high>=t.mean
      and v.forward_pe between 3 and 80 and v.currency='USD' and v.exchange in ('NYQ','NGM','NMS','ASE','NCM')
      and e.period='+1y' and e.estimate_type='earnings' and e.avg_estimate>0
      and e.number_of_analysts>=3 and e.currency='USD' and v.current_price>0 and t.current>0
      and abs(t.current/v.current_price-1)<=0.01
      qualify count(*) over(partition by symbol,report_date)=1
      """).fetchall()
    matches=collections.defaultdict(set)
    for ticker, day, *_ in rows:
        issuer=industries.get(ticker.replace(".","-"))
        if issuer and issuer[0] and issuer[1]:
            matches[(day,issuer[1])].add(issuer[0])
    deep=[(day,sic,ids) for (day,sic),ids in matches.items() if len(ids)>=5]
    return dict(rows=len(rows),symbols=len({r[0] for r in rows}),
      earliest=str(min(r[1] for r in rows)), latest=str(max(r[1] for r in rows)),
      issuersWithFourOtherIssuers=len(set().union(*(ids for _,_,ids in deep))),
      industriesWithFiveIssuers=len({sic for _,sic,_ in deep}),
      industriesWithTwentyIssuers=len({sic for _,sic,ids in deep if len(ids)>=20}),
      caveat="Current SIC mapping for coverage only. Estimate contributor count is not target coverage.")
if __name__=="__main__":
    print(json.dumps(coverage(Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text())),indent=2))
