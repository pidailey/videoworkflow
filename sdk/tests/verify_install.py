"""Run in a clean standalone installed environment, not the source checkout."""
import importlib.metadata as m
import json
import subprocess
import sys
from pathlib import Path

version=sys.argv[1] if len(sys.argv)>1 else "1.5.7"
assert m.version("pidailey")==version
assert m.packages_distributions()["pidailey_workflow"]==["pidailey"], "Ambiguous import package ownership"
for old in ("pidailey-workflow","subhajit-workflow"):
    try: m.distribution(old)
    except m.PackageNotFoundError: pass
    else: raise AssertionError("Legacy distribution remains: "+old)
reqs=m.requires("pidailey")
assert len(reqs)==1 and reqs[0].replace(" ","") in ("keyring<26,>=25","keyring>=25,<26")
assert m.version("keyring").split(".")[0]=="25"
import pidailey_workflow
from pidailey_workflow.client import USER_AGENT
assert USER_AGENT.startswith("pidailey/"+version+" ")
assert Path(pidailey_workflow.__file__).is_file()
bin_dir=Path(sys.executable).parent
expected="Installation complete.\nPython package created by Subhajit Maji.\n"
for cmd in ([str(bin_dir/"pidailey")],[str(bin_dir/"pidailey-workflow")],[sys.executable,"-m","pidailey_workflow"]):
    assert subprocess.check_output(cmd,text=True,timeout=20)==expected
cli=str(bin_dir/"pidailey")
help_text=subprocess.check_output([cli,"help"],text=True,timeout=20)
assert all(c in help_text for c in ("Available modules","login","workflow","e-commerce","registered email"))
assert "pipeline-create" not in help_text and "  video " not in help_text
assert all(command in help_text for command in ("services","jobs","files","triggers","admins","local-model"))
assert all(callable(getattr(pidailey_workflow.WorkflowClient,cmd)) for cmd in ("services","run_service","job","files","download_file","set_platform_role"))
for command in ("services","jobs","files","triggers","admins","local-model","byok-model"):
    assert "usage" in subprocess.check_output([cli,command,"--help"],text=True,timeout=20).lower()
assert subprocess.check_output([cli,"module","list"],text=True,timeout=20).count("workflow") == 1
wf=subprocess.check_output([cli,"module","workflow"],text=True,timeout=20)
assert all(c in wf for c in ("video","education","audio")) and "shopify" not in wf.lower()
ec=subprocess.check_output([cli,"module","e-commerce"],text=True,timeout=20)
assert "Shopify" in ec and "education" not in ec
for module, command in (("video","assignments"),("education","create"),("audio","report"),("account","resources")):
    scoped=subprocess.check_output([cli,module],text=True,timeout=20)
    assert f"pidailey {module} {command}" in scoped
    if module != "account":
        scoped=subprocess.check_output([cli,"module","workflow",module],text=True,timeout=20)
        assert f"pidailey module workflow {module} {command}" in scoped
scoped=subprocess.check_output([cli,"module","e-commerce","shopify"],text=True,timeout=20)
assert "pidailey module e-commerce shopify list-runs" in scoped
resolve=json.loads(subprocess.check_output([cli,"pipeline-resolve","start educational workflow"],text=True,timeout=20))
assert resolve["pipeline"]=="education" and resolve["execution_authorized"] is False
print("Standalone installation and both CLI entrypoints verified.")
