"""Generate synthetic fixtures only. No input files or third-party modules."""
import csv
import io
from datetime import date
from pathlib import Path
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

OUT = Path(__file__).parent / "fixtures"
OUT.mkdir(exist_ok=True)


def write_csv(name, rows, encoding="utf-8-sig"):
    stream = io.StringIO(newline="")
    csv.writer(stream).writerows(rows)
    (OUT / name).write_bytes(stream.getvalue().encode(encoding))


header = ["날짜", "시간", "타입", "대분류", "소분류", "내용", "금액", "화폐", "결제수단", "메모"]
rows = [
    ["2026-12-03", "08:30", "지출", "식비", "카페", "샘플카페", "-4,500원", "KRW", "예시카드", '가짜 "아침", 예시\n샘플 메모'],
    ["2026/12/04", "11:10", "수입", "용돈", "", "가짜용돈", "+20,000", "원", "가상계좌", "예시 입금"],
    ["2026.12.05", "15:40", "이체", "이동", "", "가상계좌이체", "(3,000)", "KRW", "가상계좌", "예시 이체"],
    ["12/06", "21:00", "지출", "쇼핑", "잡화", "가짜상점", "-12,500", "원", "예시카드", "샘플 & 예시"],
]
write_csv("fake-bank.csv", [header, *rows])
write_csv("fake-legacy.csv", [
    ["거래일시", "가맹점명", "이용금액(원)", "카드명", "분류"],
    ["2026.12.07 17:05:30", "가짜교통", "1,500원", "예시카드", "교통"],
    ["2026/12/08 18:12", "샘플카페", "(2,700원)", "가상카드", "카페"],
], "euc-kr")
write_csv("fake-general.csv", [
    ["이용일", "시간", "거래처", "금액", "지불수단", "메모"],
    ["2026-12-08", "12:03", "가짜상점, 예시점", "12,500원", "예시카드", '가짜 "물건"\n샘플 행'],
    ["12/09", "13:30", "샘플카페", "-2,500", "예시카드", "가짜 취소"],
])

# Minimal two-sheet OOXML. A non-standard sheet filename forces relationship lookup.
MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
DOC = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG = "http://schemas.openxmlformats.org/package/2006/relationships"
TYPES = "http://schemas.openxmlformats.org/package/2006/content-types"
SS = "application/vnd.openxmlformats-officedocument.spreadsheetml"
strings = list(header) + ["샘플카페", "가짜상점", "예시카드"]


def sheet(data):
    parts = [f'<worksheet xmlns="{MAIN}"><sheetData>']
    for n, row in enumerate(data, 1):
        parts.append(f'<row r="{n}">')
        for col, value in enumerate(row):
            ref = chr(65 + col) + str(n)
            if value == "":
                continue
            if isinstance(value, (float, int)):
                parts.append(f'<c r="{ref}"><v>{value}</v></c>')
            elif value in strings:
                parts.append(f'<c r="{ref}" t="s"><v>{strings.index(value)}</v></c>')
            else:
                parts.append(f'<c r="{ref}" t="inlineStr"><is><t>{escape(value)}</t></is></c>')
        parts.append("</row>")
    parts.append("</sheetData></worksheet>")
    return "".join(parts)


excel_rows = [header]
for i, row in enumerate(rows):
    serial = (date(2026, 12, 3 + i) - date(1899, 12, 30)).days
    h, m = map(int, row[1].split(":"))
    excel_rows.append([serial, (h * 60 + m) / 1440, *row[2:6], [-4500, 20000, -3000, -12500][i], *row[7:]])

parts = {
    "[Content_Types].xml": f'''<Types xmlns="{TYPES}">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="{SS}.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="{SS}.worksheet+xml"/>
      <Override PartName="/xl/worksheets/ledger.xml" ContentType="{SS}.worksheet+xml"/>
      <Override PartName="/xl/sharedStrings.xml" ContentType="{SS}.sharedStrings+xml"/>
    </Types>''',
    "_rels/.rels": f'<Relationships xmlns="{PKG}"><Relationship Id="rId1" Type="{DOC}/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": f'''<workbook xmlns="{MAIN}" xmlns:r="{DOC}"><workbookPr date1904="0"/>
      <sheets><sheet name="자산" sheetId="1" r:id="rId5"/><sheet name="가계부" sheetId="2" r:id="rId2"/></sheets></workbook>''',
    "xl/_rels/workbook.xml.rels": f'''<Relationships xmlns="{PKG}">
      <Relationship Id="rId2" Type="{DOC}/worksheet" Target="/xl/worksheets/ledger.xml"/>
      <Relationship Id="rId5" Type="{DOC}/worksheet" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId4" Type="{DOC}/sharedStrings" Target="sharedStrings.xml"/>
    </Relationships>''',
    "xl/sharedStrings.xml": f'<sst xmlns="{MAIN}">' + "".join(
        "<si><r><t>샘플</t></r><r><t>카페</t></r></si>" if s == "샘플카페" else f"<si><t>{escape(s)}</t></si>"
        for s in strings) + "</sst>",
    "xl/worksheets/sheet1.xml": sheet([["자산명", "화폐"], ["가상계좌", "KRW"]]),
    "xl/worksheets/ledger.xml": sheet(excel_rows),
}
with ZipFile(OUT / "fake-bank.xlsx", "w") as workbook:
    for name, xml in parts.items():
        compression = ZIP_STORED if name == "xl/workbook.xml" else ZIP_DEFLATED
        workbook.writestr(ZipInfo(name, (2026, 1, 1, 0, 0, 0)), xml.encode("utf-8"), compress_type=compression)
