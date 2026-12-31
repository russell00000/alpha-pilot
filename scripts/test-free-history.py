import datetime as dt
import json
from pathlib import Path
import tempfile
import unittest
import runpy

lib=runpy.run_path(str(Path(__file__).with_name("free-history.py")))

class TestHistory(unittest.TestCase):
    def test_cutoff_and_broker(self):
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/'a.csv'
            f.write_text("""DATE,BROKERAGE,PRICE TARGET
1/2/2024,Desk A,$110
1/3/2024,Desk A -  - 5 stars,$110 ➝ $120
1/2/2024,Desk B,$90
1/4/2024,Desk C,$150
1/1/2024,Desk D,$300
1/5/2024,Desk D,
2/1/2024,Desk E,$900
2/2/2024,Desk F,$900
1/1/2023,Desk G,$900
""")
            self.assertEqual(lib['opinions'](f,dt.date(2024,2,1)),dict(low=90,high=150,mean=120,count=3))
    def test_split_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/"series.json"
            f.write_text(json.dumps({"chart":{"result":[{"meta":{"symbol":"X","currency":"USD"},
              "timestamp":[1704067200],"indicators":{"quote":[{"close":[10]}]}}]}}))
            with self.assertRaisesRegex(ValueError,"Split basis"):
                lib['close_pair'](f,"X",dt.date(2024,1,1),dt.date(2024,1,2),100)

if __name__=="__main__":
    unittest.main()
