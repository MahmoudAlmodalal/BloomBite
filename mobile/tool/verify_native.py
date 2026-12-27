"""Check the installed application identity of a built Flutter artifact."""

import argparse
import os
import plistlib
import shutil
import subprocess
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

IDENTITIES = {
    "customer": ("com.bloombite.bloombite", "BloomBite"),
    "driver": ("com.bloombite.bloombite.driver", "BloomBite Driver"),
}


def android_identity(path):
    if path.suffix == ".apk":
        tool = shutil.which("apkanalyzer")
        if not tool:
            sdk = os.getenv("ANDROID_HOME") or os.environ["ANDROID_SDK_ROOT"]
            tool = Path(sdk) / "cmdline-tools/latest/bin/apkanalyzer"
        command = [tool, "manifest", "print", path]
    else:
        command = [
            "bundletool",
            "dump",
            "manifest",
            f"--bundle={path}",
            "--module=base",
        ]
    manifest = ET.fromstring(subprocess.check_output(command))
    label = manifest.find("application").attrib[
        "{http://schemas.android.com/apk/res/android}label"
    ]
    return manifest.attrib["package"], label


def ios_identity(path):
    if path.suffix == ".ipa":
        with zipfile.ZipFile(path) as archive:
            [name] = [
                item
                for item in archive.namelist()
                if item.startswith("Payload/")
                and item.endswith(".app/Info.plist")
                and item.count("/") == 2
            ]
            info = plistlib.loads(archive.read(name))
    else:
        info = plistlib.loads((path / "Info.plist").read_bytes())
    return info["CFBundleIdentifier"], info["CFBundleDisplayName"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=IDENTITIES)
    parser.add_argument("artifact", type=Path)
    args = parser.parse_args()
    path = args.artifact
    if path.suffix in (".apk", ".aab"):
        identity = android_identity(path)
    elif path.suffix in (".app", ".ipa"):
        identity = ios_identity(path)
    else:
        parser.error("Expected a .apk, .aab, .app or .ipa")
    if identity != IDENTITIES[args.role]:
        parser.error(f"Expected {IDENTITIES[args.role]}, got {identity}")
    print(f"{path} matches {identity[0]} ({identity[1]})")


if __name__ == "__main__":
    main()
