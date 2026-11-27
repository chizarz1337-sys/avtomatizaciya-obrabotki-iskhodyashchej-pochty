"""Read cached values from the local shipment workbook. Never evaluate formulas."""
import json
import posixpath
import re
import sys
from xml.etree import ElementTree as XML
from zipfile import BadZipFile, ZipFile

MAX_XML_BYTES = 32 * 1024 * 1024


def load_xml(book, name):
    entry = book.getinfo(name)
    if entry.file_size > MAX_XML_BYTES:
        raise ValueError(f"Слишком большой раздел книги: {name}")
    return XML.fromstring(book.read(entry))


def sheet_path(book):
    workbook = load_xml(book, "xl/workbook.xml")
    sheet = next((item for item in workbook.findall(".//{*}sheet")
                  if item.get("name") == "Sheet1"), None)
    if sheet is None:
        raise ValueError("Лист Sheet1 не найден")
    relation_id = sheet.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
    relations = load_xml(book, "xl/_rels/workbook.xml.rels")
    link = next((item for item in relations if item.get("Id") == relation_id), None)
    if link is None or link.get("TargetMode") == "External" or not link.get("Type", "").endswith("/worksheet"):
        raise ValueError("Для Sheet1 не найдена внутренняя ссылка на лист")
    target = link.attrib["Target"]
    path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "xl/" + target)
    if not path.startswith("xl/worksheets/"):
        raise ValueError("Некорректный путь к листу Sheet1")
    return path


def string_value(node):
    return "".join(item.text or "" for item in node.findall("./{*}t") + node.findall("./{*}r/{*}t"))


def read_cell(cell, strings):
    value = cell.findtext("{*}v")
    kind = cell.get("t", "n")
    if cell.find("{*}f") is not None and value in (None, ""):
        return {"value": None, "issue": "FORMULA_CACHE_MISSING"}
    if kind == "e":
        return {"value": None, "issue": "CELL_ERROR"}
    if kind == "s" and value is not None:
        if not re.fullmatch(r"[0-9]+", value) or int(value) >= len(strings):
            return {"value": None, "issue": "INVALID_SHARED_STRING"}
        value = strings[int(value)]
    elif kind == "inlineStr":
        inline = cell.find("{*}is")
        value = string_value(inline) if inline is not None else None
    elif kind not in ("n", "str"):
        return {"value": None, "issue": "UNSUPPORTED_CELL_TYPE"}
    return {"value": value, "kind": kind}


def read_rows(book):
    strings = []
    if "xl/sharedStrings.xml" in book.namelist():
        strings = [string_value(item) for item in load_xml(book, "xl/sharedStrings.xml")]
    sheet = load_xml(book, sheet_path(book))
    result = []
    seen = set()
    for row in sheet.findall("./{*}sheetData/{*}row"):
        number = int(row.attrib["r"])
        if number < 1 or number in seen:
            raise ValueError("Недопустимые или повторяющиеся номера строк")
        seen.add(number)
        cells = {}
        for cell in row:
            match = re.fullmatch(r"([A-Z]+)([1-9][0-9]*)", cell.get("r", ""))
            if not match or int(match[2]) != number:
                raise ValueError(f"Некорректная координата строки {number}")
            if match[1] in cells:
                raise ValueError(f"Повторяющаяся ячейка {match[0]}")
            cells[match[1]] = read_cell(cell, strings)
        result.append({"row": number, "cells": cells})
    return result


if __name__ == "__main__":
    try:
        with ZipFile(sys.argv[1]) as book:
            json.dump(read_rows(book), sys.stdout, ensure_ascii=True)
    except (OSError, BadZipFile, XML.ParseError, ValueError, KeyError) as error:
        print(f"Не удалось прочитать XLSX: {error}", file=sys.stderr)
        sys.exit(1)
