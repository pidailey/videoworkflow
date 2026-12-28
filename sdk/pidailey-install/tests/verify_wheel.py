"""Validate the metapackage wheel without importing or contacting the portal.

Usage: python tests/verify_wheel.py path/to/pidailey-1.3.0-py3-none-any.whl
"""

import configparser
import email
import sys
import zipfile
from pathlib import PurePosixPath


def verify(path):
    with zipfile.ZipFile(path) as wheel:
        names = wheel.namelist()
        expected_root = "pidailey-1.3.0.dist-info"
        if not names or any(
            len(PurePosixPath(name).parts) != 2
            or PurePosixPath(name).parts[0] != expected_root
            for name in names
        ):
            raise AssertionError("Metapackage wheel contains non-metadata files.")
        metadata = email.message_from_bytes(wheel.read(f"{expected_root}/METADATA"))
        if metadata["Name"] != "pidailey" or metadata["Version"] != "1.3.0":
            raise AssertionError("Unexpected distribution identity.")
        dependencies = [value.replace(" ", "") for value in metadata.get_all("Requires-Dist", [])]
        if dependencies != ["pidailey-workflow==1.3.0"]:
            raise AssertionError("Metapackage must require exactly the implementation version.")
        if metadata["Requires-Python"].replace(" ", "") != ">=3.10":
            raise AssertionError("Unexpected Python version requirement.")
        entries = configparser.ConfigParser()
        entries.read_string(wheel.read(f"{expected_root}/entry_points.txt").decode("utf-8"))
        if entries.sections() != ["console_scripts"] or dict(entries["console_scripts"]) != {
            "pidailey": "pidailey_workflow.cli:main"
        }:
            raise AssertionError("Unexpected console command entry point.")
    print("Metapackage wheel metadata and ownership verified.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python tests/verify_wheel.py path/to/wheel.whl")
    verify(sys.argv[1])
