"""Run the same heat loss calculation and PDF export through both headless interfaces."""
import json
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path


def check(cli, folder):
    source = Path(__file__).resolve().parents[1] / "openaec/everything.ifcx"
    # No display, Node, or access to the user's settings.
    env = {"HOME": str(folder), "XDG_CONFIG_HOME": str(folder), "PATH": ""}
    # The published list is all a new assistant has. Give each example a fresh
    # empty session and a separate output directory, including the PDF examples.
    cli = str(Path(cli).resolve())
    commands = json.loads(subprocess.check_output([cli, "commands", "--json"], env=env, timeout=30))["commands"]
    examples = [(c["id"], args) for c in commands for args in c["params"].get("examples", [])]
    assert examples, "commands --json lost the examples"
    for index, (command, args) in enumerate(examples):
        out = folder / f"example-{index}"
        out.mkdir()
        if "path" in args:
            args["path"] = str(out / Path(args["path"]).name)
        subprocess.run([cli, "run", "--cmd", command + "=" + json.dumps(args)], env=env, cwd=out,
                       check=True, stdout=subprocess.DEVNULL, timeout=60)
        if command.startswith("report."):
            assert Path(args["path"]).read_bytes().startswith(b"%PDF-")
    print(f"{len(examples)} command examples ran from an empty project")

    # Window inputs accepted by the standalone report must also be usable in a project.
    sample = dict(examples)
    project = sample["project.import"]
    window = sample["report.window"]["window"]
    element = project["project"]["rooms"][0]["constructions"][0]
    element["uw_breakdown"] = window

    # These files predate the cached results. Opening one is not an edit.
    ifcx = json.loads(source.read_text(encoding="utf-8"))
    attr = next(node["attributes"] for node in ifcx["data"] if "openaec::heatloss::uw" in node.get("attributes", {}))
    attr["openaec::heatloss::uw"] = window
    for ext, data in [("ifcx", ifcx), ("json", project["project"])]:
        path = folder / f"legacy-window.{ext}"
        original = json.dumps(data).encode()
        path.write_bytes(original)
        output = subprocess.check_output([cli, "run", "--in", path, "--cmd", "document.inspect", "--cmd", "calculation.run"],
                                         env=env, cwd=folder, timeout=60)
        assert not json.loads(output.splitlines()[0])["unsaved"] and path.read_bytes() == original

    del element["u_value"]
    output = subprocess.check_output([cli, "run", "--cmd", "project.import=" + json.dumps(project),
                                      "--cmd", "document.inspect", "--cmd", "calculation.run"], env=env, cwd=folder, timeout=60)
    stored = json.loads(output.splitlines()[1])["rooms"][0]["constructions"][0]
    assert stored["u_value"] == stored["uw_breakdown"]["u_w"] > 0

    name = "Huis aan de dijk"

    def steps(method):
        return [
            ("file.open", {"path": str(source)}),
            ("project.update", {"name": name}),
            ("calculation.run", {}),
            ("file.save", {"path": str(folder / f"{method}.ifcx")}),
            ("report.export", {"path": str(folder / f"{method}.pdf")}),
        ]

    args = [cli, "run"]
    for command, params in steps("run"):
        args.extend(["--cmd", f"{command}={json.dumps(params)}"])
    subprocess.run(args, env=env, check=True, stdout=subprocess.DEVNULL, timeout=90)

    with subprocess.Popen([cli, "serve", "--read-root", source.parent, "--write-root", folder],
                          env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as server:
        try:
            address = json.loads(server.stdout.readline())
            for command, params in steps("serve"):
                request = urllib.request.Request(
                    address["url"] + "/v1/tools/" + command, data=json.dumps(params).encode(),
                    headers={"Authorization": "Bearer " + address["key"], "Content-Type": "application/json"},
                )
                with urllib.request.urlopen(request, timeout=90) as response:
                    response.read()
        finally:
            server.terminate()

    # A replacement import may never inherit the path of a file opened before it.
    original = folder / "A.json"
    project = {"info": {"name": "A"}, "building": {}, "climate": {}, "ventilation": {}, "rooms": []}
    original.write_text(json.dumps(project))
    before = original.read_bytes()
    other = {**project, "info": {"name": "B"}}
    imported = subprocess.run([cli, "run", "--in", original, "--cmd", "project.import=" + json.dumps({"project": other}),
                               "--cmd", "document.inspect", "--cmd", "file.save"], env=env, capture_output=True, timeout=30)
    assert original.read_bytes() == before, "import overwrote the open file"
    assert imported.returncode == 1 and b"path is needed" in imported.stderr
    state = json.loads(imported.stdout.splitlines()[1])
    assert state["path"] is None and state["project"]["info"]["name"] == "B" and state["unsaved"]

    # Even an explicit overwrite on a copy command may not replace an open document.
    export = subprocess.run([cli, "run", "--in", original, "--cmd", "project.exportJson=" +
                             json.dumps({"path": str(original), "overwrite": True})], env=env, capture_output=True, timeout=30)
    assert export.returncode == 1 and original.read_bytes() == before, "export overwrote its open source"

    results = []
    for method in ("run", "serve"):
        saved = folder / f"{method}.ifcx"
        state = json.loads(subprocess.check_output([cli, "run", "--in", saved, "--cmd", "document.inspect"],
                                                   env=env, timeout=30))
        assert state["project"]["info"]["name"] == name
        assert state["result"]["rooms"] and not state["resultOutdated"]
        results.append(state["result"])
        pdf = (folder / f"{method}.pdf").read_bytes()
        assert pdf.startswith(b"%PDF-") and pdf.rstrip().endswith(b"%%EOF")
    assert results[0] == results[1]
    print("run and serve without a display: same result after reopening, both PDFs exported")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as home:
        check(sys.argv[1], Path(home))
