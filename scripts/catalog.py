"""Regenerate the public model directory without copying credentials or live rates."""
import json
import re
import subprocess
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def public(resource):
    raw = subprocess.check_output(["curl", "-fsSL", "--max-time", "20", "https://maxapi.ai/api/" + resource])
    return json.loads(raw)


def entries(catalog):
    endpoints = catalog["supported_endpoint"]
    for model in sorted(catalog["data"], key=lambda m: m["model_name"]):
        name = model["model_name"]
        paths = sorted({endpoints[k]["path"] for k in model["supported_endpoint_types"]})
        if not paths or not re.fullmatch(r"[\w./:+-]+", name):
            raise ValueError(f"Review catalog entry {name!r}")
        yield name, paths


def directory(catalog, language, stamp):
    def t(zh, en):
        return zh if language == "cn" else en
    spec = json.loads((ROOT / language / "openapi.json").read_text())
    slugs = {url: next(iter(operations.values()))["operationId"] for url, operations in spec["paths"].items()}
    title = t("模型与协议一览", "Model and protocol directory")
    desc = t(f"{stamp} 公开目录快照。请按当前密钥与模型广场核对可用性。",
             f"Public catalog snapshot for {stamp}. Verify access against the current catalog and key.")
    lines = ["---", f'title: "{title}"', f'description: "{desc}"', "---", "",
             t("点击接口路径查看请求参数。模型分批开放，文档中的其他协议需要模型明确支持。",
               "Select a path for request parameters. Other documented protocols require explicit model support."), "",
             t("[实时模型广场](https://maxapi.ai/models) · [当前密钥的模型](/cn/api/models)",
               "[Live catalog](https://maxapi.ai/models) · [Models for this key](/en/api/models)"), "",
             t("| 模型 ID | 目录标注的接口 |", "| Model ID | Listed endpoints |"), "| --- | --- |"]
    for name, paths in entries(catalog):
        links = [f"[`{route}`](/{language}/api/{slugs[route]})" for route in paths]
        lines.append(f"| `{name}` | {' · '.join(links)} |")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    catalog = public("pricing")
    if not catalog.get("success") or not catalog.get("data"):
        raise SystemExit("Empty catalog")
    for language in ("cn", "en"):
        target = ROOT / language / "guides/availability.mdx"
        target.write_text(directory(catalog, language, date.today().isoformat()))

