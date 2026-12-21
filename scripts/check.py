"""Validate navigation, paired examples, and optionally the live public catalog."""
import json
import re
import subprocess
import sys
from reference import MODELS, ROOT
from catalog import directory as render_catalog, public

def check(condition, message):
    if not condition:
        raise SystemExit(message)

def load(file):
    return json.loads((ROOT / file).read_text())

languages = load("docs.json")["navigation"]["languages"]
check([lang["language"] for lang in languages] == ["cn", "en"], "Expected cn and en")
check([lang.get("default", False) for lang in languages] == [True, False], "Expected Chinese as default")
previous = None
for lang in languages:
    code = lang["language"]
    base = ROOT / code
    pages = [p for tab in lang["tabs"] for group in tab["groups"] for p in group["pages"]]
    actual = {p.relative_to(ROOT).with_suffix("").as_posix() for p in base.rglob("*.mdx")}
    check(set(pages) == actual and len(pages) == len(actual), f"{code} navigation drift: {actual ^ set(pages)}")
    spec = load(f"{code}/openapi.json")
    operations = {(method, route) for route, operations in spec["paths"].items() for method in operations}
    documented = set()
    examples = {}
    for page in pages:
        body = (ROOT / (page + ".mdx")).read_text()
        check(not re.search(r"@[a-z]+@|/@/|sk-[\w-]{16,}", body), f"Unresolved token or credential in {page}")
        name = page.split("/", 1)[1]
        if name.startswith("api/"):
            _, source, method, route = re.search(r"^openapi: .+$", body, re.M).group().split()
            check(source == f"/{code}/openapi.json" and method.lower() in spec["paths"][route], page)
            check((method.lower(), route) not in documented, f"Duplicate API page: {page}")
            documented.add((method.lower(), route))
        examples[name] = re.findall(r"```(\w+)\n(.*?)\n```", body, re.S)
        for kind, snippet in examples[name]:
            if kind == "json":
                json.loads(snippet)
            elif kind == "bash":
                subprocess.run(["bash", "-n"], input=snippet, text=True, check=True)
                for payload in re.findall(r"-d '(.*?)'", snippet, re.S):
                    json.loads(payload)
            elif kind == "python":
                compile(snippet, page, "exec")
            elif kind == "javascript":
                subprocess.run(["node", "--input-type=module", "--check"], input=snippet, text=True, check=True)
    check(documented == operations, f"Missing API pages in {code}: {operations - documented}")
    check(previous is None or previous == examples, "Translated pages or code examples differ")
    previous = examples
    directory = (base / "guides/models.mdx").read_text()
    for model in MODELS:
        check(f"`{model}`" in directory, f"Missing {model} in {code} model directory")
    print(f"{code}: {len(pages)} pages, {len(spec['paths'])} endpoints")

if "--live" in sys.argv:
    info = public("status")["data"]
    catalog = public("pricing")
    check(any(item.get("is_default") and item["url"] == spec["servers"][0]["url"] for item in info["api_info"]), "Default API host changed")
    check(info["version"].lstrip("v") == spec["info"]["version"], "Review the new gateway version")
    models = {m["model_name"] for m in catalog["data"]}
    check("gpt-4o" in models and "midjourney-imagine" in models, "Review quickstart examples")
    for name, ep in catalog["supported_endpoint"].items():
        check(ep["method"].lower() in spec["paths"].get(ep["path"], {}), f"Review endpoint {name}")
    for lang in languages:
        code = lang["language"]
        snapshot = (ROOT / code / "guides/availability.mdx").read_text()
        stamp = re.search(r"\d{4}-\d{2}-\d{2}", snapshot).group()
        check(render_catalog(catalog, code, stamp) == snapshot, "Catalog changed. Review and run python3 scripts/catalog.py")
    print(f"{info['version']}: {len(models)} public models, host and endpoints match")
