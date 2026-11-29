"""Compare each prepared source reference with its original CSV record."""

import csv
import hashlib
import json
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"


def load(category, filename):
    prepared = json.loads(
        (DATA / "processed" / category / filename).read_text(encoding="utf-8")
    )
    raw = DATA / "raw" / category / prepared["file"]
    assert hashlib.sha256(raw.read_bytes()).hexdigest() == prepared["sha256"]
    return prepared, raw


salary, salary_path = load("salary", "2025.json")
with salary_path.open(encoding="utf-8-sig", newline="") as stream:
    csv_rows = list(csv.reader(stream))
year_header, column_header = csv_rows[:2]
monthly_index = next(i for i, value in enumerate(column_header) if "DD_10" in value)
worker_index = next(i for i, value in enumerate(column_header) if "WORKERCNT" in value)
assert year_header[monthly_index] == "Y2025 2025"
assert "천원" in column_header[monthly_index]
expected_keys = {(str(code), band) for code in range(1, 10) for band in range(1, 6)}
assert len(salary["rows"]) == len(expected_keys)
for row in salary["rows"]:
    expected_keys.remove((row["code"], row["band"]))
    raw = csv_rows[row["row"] - 1]
    assert raw[0] == f'{row["sourceCode"]} {row["label"]}'
    assert raw[1] == "13102113878SEXS.0 전체"
    assert raw[2] == f'13102113878CAREER.{row["band"]} {row["bandLabel"]}'
    assert int(raw[monthly_index]) == row["monthlyThousandWon"]
    assert int(raw[worker_index]) == row["workerCount"]
assert not expected_keys

ncs, ncs_path = load("ncs", "units.json")
with ncs_path.open(encoding="utf-8-sig", newline="") as stream:
    records = csv.DictReader(stream)
    line = 2
    by_line = {}
    for record in records:
        by_line[line] = record
        line = records.line_num + 1

assert len({unit["unitCode"] for unit in ncs["units"]}) == len(ncs["units"])
for unit in ncs["units"]:
    identifying_columns = {
        "NCS세분류코드": unit["code"],
        "세분류명": unit["label"],
        "능력단위분류번호": unit["unitCode"],
        "능력단위명": unit["unit"],
    }
    for row in (unit["row"], unit["objectiveRow"], unit["hoursRow"]):
        if row is not None:
            for key, value in identifying_columns.items():
                assert by_line[row][key].strip() == value, (row, key)
    if unit["objectiveRow"]:
        assert by_line[unit["objectiveRow"]]["훈련목표"].strip() == unit["objective"]
    if unit["hoursRow"]:
        assert float(by_line[unit["hoursRow"]]["훈련시간"].strip()) == unit["hours"]

print(f'PASS: {len(salary["rows"])} wage cells, {len(ncs["units"])} NCS references, both CSV SHA-256 hashes')
