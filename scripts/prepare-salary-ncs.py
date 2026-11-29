"""Normalize the copied survey exports. Run from any directory with Python 3."""
from collections import Counter, defaultdict
import csv
from decimal import Decimal, InvalidOperation
import hashlib
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
SOURCE = "https://www.moel.go.kr/news/enews/report/enewsView.do?news_seq=19337"
NCS_SOURCE = "https://www.data.go.kr/data/15175394/fileData.do"


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temp.replace(path)


def metadata(path):
    return {"file": path.name, "bytes": path.stat().st_size,
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}


def number(value):
    try:
        n = Decimal(value.replace(",", "").strip())
        if not n.is_finite() or n < 0:
            return None
        return int(n) if n == int(n) else float(n)
    except InvalidOperation:
        return None


def salary():
    paths = sorted((DATA / "raw/salary").glob("*.csv"))
    if len(paths) != 6:
        raise ValueError(f"Expected six salary exports, found {len(paths)}")
    tables = []
    for path in paths:
        meta = metadata(path)
        with path.open(encoding="utf-8-sig", newline="") as f:
            years, columns, *raw = csv.reader(f)
        dim = next(i for i, h in enumerate(years) if re.fullmatch(r"Y(\d{4}) \1", h))
        year = int(years[dim][1:5])
        if dim not in (2, 3) or len(columns) != len(years) or len(set(years[dim:])) != 1:
            raise ValueError(f"Unexpected export headers in {path.name}")
        if any(len(row) != len(columns) for row in raw):
            raise ValueError(f"Malformed row in {path.name}")
        missing, keys = Counter(), set()
        rows, duplicates, rounding, anomalies = [], 0, 0, 0
        for line, values in enumerate(raw, 3):
            key = tuple(values[:dim])
            if key in keys:
                duplicates += 1
                continue
            keys.add(key)
            dimensions = [v.split(" ", 1) for v in key]
            cells = {c: number(v) for c, v in zip(columns[dim:], values[dim:])}
            for c, v in cells.items():
                if v is None:
                    missing[c] += 1
            def metric(code):
                return next((v for c, v in cells.items() if c.split()[0].endswith(code)), None)
            monthly, pay, bonus = metric("DD_10"), metric("TOPPAY") if dim == 3 else metric("DD_5"), metric("DD_12")
            if all(isinstance(v, (int, float)) for v in (monthly, pay, bonus)):
                delta = abs(monthly - pay - bonus)
                rounding += delta == 1
                anomalies += delta > 1
            rows.append({"line": line, "occupation": dimensions[0], "sex": dimensions[1],
                         "career": dimensions[2] if dim == 3 else None, "cells": cells})
        classification = "KSCO7" if "KSCO7" in columns[0] else "KSCO6" if "KSCO6" in columns[0] else "CSV 역사 직종 분류(JOBS)"
        tables.append({**meta, "year": year, "classification": classification, "withCareer": dim == 3,
                       "columns": columns, "rows": rows, "rawRows": len(raw), "missing": dict(missing),
                       "duplicates": duplicates, "rounding": rounding, "anomalies": anomalies})
    if {(t["year"], t["withCareer"]) for t in tables} != {(y, c) for y in (2008, 2019, 2025) for c in (False, True)}:
        raise ValueError("Incomplete or duplicated year/table pairs")
    selected = next(t for t in tables if t["year"] == 2025 and t["withCareer"])
    total_column = next(h for h in selected["columns"] if "DD_10" in h and "천원" in h)
    worker_column = next(h for h in selected["columns"] if "WORKERCNT" in h)
    if selected["classification"] != "KSCO7" or selected["duplicates"] or selected["anomalies"]:
        raise ValueError("The 2025 table failed classification, uniqueness or wage checks")
    usable = []
    for r in selected["rows"]:
        occ = re.fullmatch(r"210514KSCO7_([1-9])", r["occupation"][0])
        band = re.fullmatch(r"13102113878CAREER\.([1-5])", r["career"][0])
        amount = r["cells"][total_column]
        if occ and band and r["sex"] == ["13102113878SEXS.0", "전체"] and isinstance(amount, int) and amount > 0:
            usable.append({"code": occ[1], "label": r["occupation"][1], "sourceCode": r["occupation"][0],
                           "band": int(band[1]), "bandLabel": r["career"][1], "monthlyThousandWon": amount,
                           "workerCount": r["cells"][worker_column], "row": r["line"]})
    if len({(r["code"], r["band"]) for r in usable}) != 45 or len(usable) != 45:
        raise ValueError("Expected 45 distinct 2025 occupation/career cells")
    write_json(DATA / "processed/salary/exports.json", tables)
    write_json(DATA / "processed/salary/2025.json", {**{k: selected[k] for k in ("file", "sha256", "bytes", "year", "classification")}, "sourceUrl": SOURCE, "rows": usable})

    lines = ["# 임금 CSV 검증", "",
             "고용노동부 고용형태별근로실태조사의 사용자 제공 CSV를 읽었다. UTF-8 BOM, 2단 헤더이며 아래 행 수는 헤더 제외.", "",
             "| 파일 | 바이트 | SHA-256 | 연도 | 분류 | 행/열 | 직종 수(전체 포함) | 결측/중복 | 월합계 1천원 차이 / 초과 |",
             "|---|---:|---|---:|---|---|---:|---|---|"]
    for t in tables:
        occupations = {tuple(r["occupation"]) for r in t["rows"]}
        lines.append(f'| {t["file"]} | {t["bytes"]} | `{t["sha256"]}` | {t["year"]} | {t["classification"]} | {t["rawRows"]}/{len(t["columns"])} | {len(occupations)} | {sum(t["missing"].values())}/{t["duplicates"]} | {t["rounding"]}/{t["anomalies"]} |')
    for t in tables:
        lines += ["", f'## {t["year"]} {"경력별" if t["withCareer"] else "직종·성별"}',
                  "", "- 열: " + " / ".join(t["columns"]),
                  "- 성별: " + ", ".join(dict.fromkeys(r["sex"][1] for r in t["rows"])),
                  "- 직종: " + ", ".join(dict.fromkeys(r["occupation"][1] for r in t["rows"])),
                  "- 경력: " + (", ".join(dict.fromkeys(r["career"][1] for r in t["rows"])) if t["withCareer"] else "경력별 행 없음")]
    lines += ["", "## 사용 규칙", "",
              "- 2025 KSCO 7차 직업 대분류 1~9와 5개 경력 구간의 성별 전체 행 45개만 사용한다. 전직종/전경력과 2019·2008은 참고 보관한다.",
              "- 2019는 6차, 2008은 별도 역사 분류와 원 단위다. 분류나 연도를 혼합하거나 누락 셀에 과거 값을 대입하지 않는다.",
              "- 2025 월임금총액(천원)은 월급여액(정액+초과)과 전년도 특별급여 월환산분을 포함한다. 연간 환산액(원) = 월임금총액 × 1,000 × 12. 특별급여는 다시 더하지 않는다. 천원 표기 반올림으로 구성값 합과 1천원 차이가 날 수 있다.",
              "- 2025 직종·성별 파일의 정액급여와 초과급여는 경력별 표에 별도 열로 제공되지 않는다. 두 표를 합쳐 경력별 정액급여를 추정하지 않는다.",
              "- 근로자수는 표의 집계값이다. 조사 표본수나 신뢰구간으로 해석하지 않는다. 원본에 개인별 분포와 상·하한이 없어 평균 참고값만 제공한다.",
              "- 해당 조사 직종 통계의 적용 범위는 상용근로자 5인 이상 사업체의 상용근로자 기준이다. 현재 개인 계약연봉 및 채용 기업의 제안액과 다를 수 있다.",
              "", f"- [고용노동부 2025년 조사 발표]({SOURCE})",
              "- [KOSIS 조사 대상 안내](https://kosis.kr/civilComplaint/qnaDetail.do?boardIdx=18632)"]
    report = DATA / "reports/SALARY_DATA_AUDIT.md"
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("Salary exports:", len(tables), "usable 2025 cells:", len(usable))


def ncs():
    paths = list((DATA / "raw/ncs").glob("*.csv"))
    if len(paths) != 1:
        raise ValueError("Expected one NCS training data export")
    path = paths[0]
    fields = ("NCS세분류코드", "세분류명", "능력단위분류번호", "능력단위명", "훈련목표", "훈련시간")
    groups, missing = defaultdict(dict), Counter()
    count = invalid = repeats = conflicts = 0
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if not set(fields).issubset(reader.fieldnames or []):
            raise ValueError("Invalid NCS header")
        previous_line = reader.line_num
        for row in reader:
            source_row = previous_line + 1
            previous_line = reader.line_num
            count += 1
            values = [(row.get(k) or "").strip() for k in fields]
            for f, value in zip(fields, values):
                if not value:
                    missing[f] += 1
            code, label, unit_code, unit, objective, hours = values
            if not (re.fullmatch(r"\d{8}", code) and re.fullmatch(r"\d{10}_\d{2}v\d+", unit_code) and unit_code.startswith(code) and label and unit):
                invalid += 1
                continue
            existing = groups[code].get(unit_code)
            if existing:
                repeats += 1
                if (existing["unit"], existing["label"]) != (unit, label):
                    conflicts += 1
                else:
                    if not existing["objective"] and objective:
                        existing["objective"] = objective
                        existing["objectiveRow"] = source_row
                    if existing["hours"] is None:
                        existing["hours"] = number(hours)
                        if existing["hours"] is not None:
                            existing["hoursRow"] = source_row
                continue
            groups[code][unit_code] = {"code": code, "label": label, "unitCode": unit_code, "unit": unit,
                                       "objective": objective, "hours": number(hours),
                                       "row": source_row, "objectiveRow": source_row if objective else None,
                                       "hoursRow": source_row if number(hours) is not None else None}
    units = [u for code in sorted(groups) for _, u in sorted(groups[code].items())]
    report = {**metadata(path), "sourceUrl": NCS_SOURCE, "encoding": "UTF-8 BOM", "rows": count,
              "columns": reader.fieldnames, "subcategories": len(groups), "units": len(units),
              "repeatedRows": repeats, "invalidRows": invalid, "labelConflicts": conflicts, "missing": dict(missing)}
    write_json(DATA / "processed/ncs/units.json", {**metadata(path), "sourceUrl": NCS_SOURCE, "units": units})
    write_json(DATA / "reports/NCS_DATA_AUDIT.json", report)
    print("NCS source rows:", count, "subcategories:", len(groups), "unique units:", len(units), "excluded:", invalid)


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) == 2 else ""
    if action not in ("salary", "ncs"):
        sys.exit("Usage: python scripts/prepare-salary-ncs.py salary|ncs")
    (salary if action == "salary" else ncs)()
