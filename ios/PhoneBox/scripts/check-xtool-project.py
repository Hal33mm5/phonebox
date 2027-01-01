#!/usr/bin/env python3
"""Check the xtool project generator against the XcodeGen project.

Runs as XcodeGen's postGenCommand after `xcodegen generate`, or with the
directory written by `generate-xtool-project.py --out DIR`. Compares the
generated Info.plist and target build settings with XcodeGen's and exits
non-zero on drift.
"""
import json
import plistlib
import subprocess
import sys
import tempfile
from pathlib import Path

PROJ = Path(__file__).resolve().parent.parent
CONFIGS = ("Debug", "Release")


def fail(message):
    print(f"error: {message}", file=sys.stderr)
    raise SystemExit(1)


def load_plist(path):
    with open(path, "rb") as f:
        return plistlib.load(f)


def text(value):
    if isinstance(value, bool):
        return "YES" if value else "NO"
    return str(value)


def same_setting(key, expected, actual):
    if key == "SDKROOT":
        # xcodebuild resolves the SDK alias to the installed SDK path.
        return Path(text(actual)).name.lower().startswith(text(expected).lower())
    if key == "INFOPLIST_FILE":
        def resolved(path):
            path = Path(text(path))
            return (path if path.is_absolute() else PROJ / path).resolve()
        return resolved(expected) == resolved(actual)
    return text(expected) == text(actual)


def xcodegen_settings(config):
    result = subprocess.run(
        [
            "xcodebuild",
            "-project",
            "PhoneBox.xcodeproj",
            "-scheme",
            "PhoneBox",
            "-configuration",
            config,
            "-showBuildSettings",
            "-json",
        ],
        cwd=PROJ,
        check=True,
        text=True,
        capture_output=True,
    )
    targets = json.loads(result.stdout)
    target = next((t for t in targets if t.get("target") == "PhoneBox"), None)
    if target is None:
        if len(targets) == 1:
            target = targets[0]
        else:
            fail(f"xcodebuild did not report the PhoneBox target ({config})")
    return target["buildSettings"]


def check(out):
    generated = json.loads((out / "PhoneBox.xcodeproj" / "project.xcproj").read_text())
    settings = {**generated["build-settings"], **generated["targets"][0]["build-settings"]}

    info = load_plist(out / "Support" / "Info.plist")
    minimum_os = info.pop("MinimumOSVersion", None)
    expected_info = load_plist(PROJ / "Support" / "Info.plist")
    if info != expected_info:
        missing = sorted(set(expected_info) - set(info))
        extra = sorted(set(info) - set(expected_info))
        changed = sorted(k for k in set(info) & set(expected_info) if info[k] != expected_info[k])
        fail(f"Info.plist differs from XcodeGen: missing={missing} extra={extra} changed={changed}")
    if minimum_os != settings.get("IPHONEOS_DEPLOYMENT_TARGET"):
        fail(f"Info.plist MinimumOSVersion {minimum_os!r} does not match the generated deployment target")

    problems = []
    for config in CONFIGS:
        actual = xcodegen_settings(config)
        for key, expected in settings.items():
            if not same_setting(key, expected, actual.get(key)):
                problems.append(f"{config} {key}: XcodeGen={actual.get(key)!r}, xtool={expected!r}")
    if problems:
        fail("build settings differ from XcodeGen:\n" + "\n".join(problems))

    print(f"xtool project matches XcodeGen ({', '.join(CONFIGS)})")


def main():
    if len(sys.argv) > 2:
        fail("usage: check-xtool-project.py [<generated-xtool-dir>]")
    if len(sys.argv) == 2:
        check(Path(sys.argv[1]).resolve())
        return
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp)
        subprocess.run(
            [sys.executable, str(PROJ / "scripts" / "generate-xtool-project.py"), "--out", str(out)],
            check=True,
        )
        check(out)


if __name__ == "__main__":
    main()
