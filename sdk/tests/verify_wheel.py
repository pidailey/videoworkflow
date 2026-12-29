"""Check self-contained Pidailey wheel package identity, files and entrypoints."""
import configparser
import email
import sys
import zipfile
from pathlib import PurePosixPath

MODULES = frozenset(("__init__", "__main__", "account_tools", "cli", "client", "errors",
                     "module_cli", "pipeline_cli", "pipeline_resolver", "pipeline_tools", "guided_cli", "terminal_ui", "session_store", "apple_keychain", "monitoring", "run_lifecycle", "lifecycle_cli",
                     "platform_jobs", "platform_files", "platform_access", "platform_cli", "local_models", "byok_models"))

def verify(path, version="1.5.7"):
    root=f"pidailey-{version}.dist-info"
    with zipfile.ZipFile(path) as wheel:
        names=wheel.namelist()
        assert len(names)==len(set(names)), "Duplicate wheel entries"
        assert all(len(PurePosixPath(n).parts)==2 and PurePosixPath(n).parts[0] in (root,"pidailey_workflow") for n in names), "Unexpected wheel files"
        modules={n for n in names if n.startswith("pidailey_workflow/")}
        assert modules=={f"pidailey_workflow/{m}.py" for m in MODULES}, "Incomplete or unexpected SDK package contents"
        metadata=email.message_from_bytes(wheel.read(root+"/METADATA"))
        assert metadata["Name"]=="pidailey" and metadata["Version"]==version
        requirements=metadata.get_all("Requires-Dist",[])
        assert len(requirements)==1 and requirements[0].replace(" ","") in ("keyring<26,>=25","keyring>=25,<26"), "Expected only the OS keyring dependency"
        assert metadata["Requires-Python"].replace(" ","")==">=3.10"
        entries=configparser.ConfigParser()
        entries.read_string(wheel.read(root+"/entry_points.txt").decode("utf-8"))
        assert entries.sections()==["console_scripts"] and dict(entries["console_scripts"])=={
            "pidailey":"pidailey_workflow.cli:main","pidailey-workflow":"pidailey_workflow.cli:main"}
    print("Standalone wheel identity, complete implementation and entrypoints verified.")

if __name__=="__main__":
    if len(sys.argv) not in (2,3):
        raise SystemExit("Usage: python sdk/tests/verify_wheel.py path/to/pidailey.whl [VERSION]")
    verify(*sys.argv[1:])
