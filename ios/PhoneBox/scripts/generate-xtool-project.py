#!/usr/bin/env python3
"""Generate the ignored Xcode project files xtool needs on Linux.

The checked-in project.yml is the source of truth for macOS/XcodeGen. xtool
reads project.xcproj and needs Support/Info.plist and a shared scheme that are
normally generated in Xcode; this script writes those files with the same
target settings and shared panel assets. --out writes them to another folder
for the CI check against XcodeGen.
"""
import argparse
import json
import plistlib
from pathlib import Path

PROJ = Path(__file__).resolve().parent.parent
SRC = PROJ / "PhoneBox"
BUNDLE_ID = "net.oxog.phonebox.ios"
DEPLOYMENT_TARGET = "15.0"

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--out", type=Path, default=PROJ, help="directory to write the generated files into")
OUT = parser.parse_args().out.resolve()


def oid(n):
    return f"AA{n:022X}"


ids = iter(range(1, 10_000))


def next_id():
    return oid(next(ids))


swift_files = sorted(
    path.relative_to(PROJ).as_posix() for path in SRC.rglob("*.swift") if path.is_file()
)
if not swift_files:
    raise SystemExit(f"no Swift sources found under {SRC}")

for required in [SRC / "Assets.xcassets", SRC / "Resources" / "PanelShim.js"]:
    if not required.exists():
        raise SystemExit(f"missing required iOS resource: {required}")

top_files = []
for path in swift_files:
    top_files.append(
        {
            "id": next_id(),
            "path": path,
            "type": "sourcecode.swift",
            "target-membership": ["PhoneBox/compile-sources"],
        }
    )
top_files.append(
    {
        "id": next_id(),
        "path": "PhoneBox/Assets.xcassets",
        "type": "folder.assetcatalog",
        "target-membership": ["PhoneBox/resources"],
    }
)
top_files.append(
    {
        "id": next_id(),
        "path": "PhoneBox/Resources/PanelShim.js",
        "type": "sourcecode.javascript",
        "target-membership": ["PhoneBox/resources"],
    }
)
# Local package root marker so xtool marks PhoneBoxKit as a root package.
top_files.append({"id": next_id(), "path": "PhoneBoxKit", "type": "folder"})
product_ref_id = next_id()
top_files.append(
    {
        "id": product_ref_id,
        "path": "PhoneBox.app",
        "type": "wrapper.application",
    }
)

target_id = next_id()
script_phase_id = next_id()

script = "\n".join(
    [
        "set -eu",
        'panel_src="${SRCROOT}/../../android/app/src/main/assets/www"',
        'resources_dir="${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}"',
        'if [ ! -f "${panel_src}/index.html" ]; then',
        '  echo "error: the PhoneBox panel is missing at ${panel_src}" >&2',
        "  exit 1",
        "fi",
        'rm -rf "${resources_dir}/www"',
        'mkdir -p "${resources_dir}/www"',
        'cp -R "${panel_src}/." "${resources_dir}/www/"',
        'find "${resources_dir}/www" -name .DS_Store -delete',
        "",
    ]
)

project = {
    "id": next_id(),
    "default-configuration": "Debug",
    "configurations": ["Debug", "Release"],
    "localizations": {"development": "en", "supported": []},
    "build-settings": {
        "IPHONEOS_DEPLOYMENT_TARGET": DEPLOYMENT_TARGET,
        "SDKROOT": "iphoneos",
        "SWIFT_VERSION": "5.0",
        "TARGETED_DEVICE_FAMILY": "1,2",
    },
    "packages": [{"kind": "local", "path": "PhoneBoxKit"}],
    "files": top_files,
    "targets": [
        {
            "id": target_id,
            "name": "PhoneBox",
            "product": f"id:{product_ref_id}",
            "product-type": "application",
            "build-phases": [
                "compile-sources",
                "frameworks",
                "resources",
                {
                    "kind": "script",
                    "id": script_phase_id,
                    "name": "Copy the PhoneBox web panel",
                    "shell": "/bin/sh",
                    "script": script.split("\n"),
                    "run-on-every-build": True,
                },
            ],
            "dependencies": [
                {
                    "kind": "package",
                    "package": "PhoneBoxKit",
                    "product-name": "PhoneBoxKit",
                }
            ],
            "package-product-members": [
                {
                    "package": "PhoneBoxKit",
                    "product-name": "PhoneBoxKit",
                    "build-phase": {"build-phase": "frameworks"},
                }
            ],
            "build-settings": {
                "PRODUCT_BUNDLE_IDENTIFIER": BUNDLE_ID,
                "PRODUCT_NAME": "PhoneBox",
                "MARKETING_VERSION": "0.1.0",
                "CURRENT_PROJECT_VERSION": "1",
                "SWIFT_VERSION": "5.0",
                "TARGETED_DEVICE_FAMILY": "1,2",
                "GENERATE_INFOPLIST_FILE": "NO",
                "INFOPLIST_FILE": "Support/Info.plist",
                "CODE_SIGN_STYLE": "Automatic",
                "ASSETCATALOG_COMPILER_APPICON_NAME": "AppIcon",
                "ENABLE_USER_SCRIPT_SANDBOXING": "NO",
            },
        }
    ],
}

xcodeproj = OUT / "PhoneBox.xcodeproj"
schemes = xcodeproj / "xcshareddata" / "xcschemes"
schemes.mkdir(parents=True, exist_ok=True)
(xcodeproj / "project.xcproj").write_text(json.dumps(project, indent=2) + "\n")

scheme = f"""<?xml version="1.0" encoding="UTF-8"?>
<Scheme
   LastUpgradeVersion = "1600"
   version = "1.7">
   <BuildAction
      parallelizeBuildables = "YES"
      buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry
            buildForTesting = "YES"
            buildForRunning = "YES"
            buildForProfiling = "YES"
            buildForArchiving = "YES"
            buildForAnalyzing = "YES">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "{target_id}"
               BuildableName = "PhoneBox.app"
               BlueprintName = "PhoneBox"
               ReferencedContainer = "container:PhoneBox.xcodeproj">
            </BuildableReference>
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <TestAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      shouldUseLaunchSchemeArgsEnv = "YES">
   </TestAction>
   <LaunchAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      launchStyle = "0"
      useCustomWorkingDirectory = "NO"
      ignoresPersistentStateOnLaunch = "NO"
      debugDocumentVersioning = "YES"
      debugServiceExtension = "internal"
      allowLocationSimulation = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         <BuildableReference
            BuildableIdentifier = "primary"
            BlueprintIdentifier = "{target_id}"
            BuildableName = "PhoneBox.app"
            BlueprintName = "PhoneBox"
            ReferencedContainer = "container:PhoneBox.xcodeproj">
         </BuildableReference>
      </BuildableProductRunnable>
   </LaunchAction>
   <ArchiveAction
      buildConfiguration = "Release"
      revealArchiveInOrganizer = "YES">
   </ArchiveAction>
</Scheme>
"""
(schemes / "PhoneBox.xcscheme").write_text(scheme)

info = {
    "CFBundleDevelopmentRegion": "$(DEVELOPMENT_LANGUAGE)",
    "CFBundleDisplayName": "PhoneBox",
    "CFBundleExecutable": "$(EXECUTABLE_NAME)",
    "CFBundleIdentifier": "$(PRODUCT_BUNDLE_IDENTIFIER)",
    "CFBundleInfoDictionaryVersion": "6.0",
    "CFBundleName": "$(PRODUCT_NAME)",
    "CFBundlePackageType": "APPL",
    "CFBundleShortVersionString": "0.1.0",
    "CFBundleVersion": "1",
    "CFBundleURLTypes": [
        {
            "CFBundleTypeRole": "Editor",
            "CFBundleURLName": "net.oxog.phonebox",
            "CFBundleURLSchemes": ["phonebox"],
        }
    ],
    "LSRequiresIPhoneOS": True,
    "MinimumOSVersion": DEPLOYMENT_TARGET,
    "UILaunchScreen": {},
    "UIRequiresFullScreen": True,
    "UIStatusBarHidden": True,
    "UIViewControllerBasedStatusBarAppearance": False,
    "UISupportedInterfaceOrientations": [
        "UIInterfaceOrientationPortrait",
        "UIInterfaceOrientationLandscapeLeft",
        "UIInterfaceOrientationLandscapeRight",
    ],
    "UISupportedInterfaceOrientations~ipad": [
        "UIInterfaceOrientationPortrait",
        "UIInterfaceOrientationPortraitUpsideDown",
        "UIInterfaceOrientationLandscapeLeft",
        "UIInterfaceOrientationLandscapeRight",
    ],
    "NSCameraUsageDescription": "PhoneBox scans the pairing QR code that your desktop agent shows.",
    "NSLocalNetworkUsageDescription": "PhoneBox connects to your paired computer on the local network or Tailscale.",
    "ITSAppUsesNonExemptEncryption": False,
}
support = OUT / "Support"
support.mkdir(parents=True, exist_ok=True)
with open(support / "Info.plist", "wb") as f:
    plistlib.dump(info, f, fmt=plistlib.FMT_XML, sort_keys=True)

print(f"Generated {xcodeproj} and {support / 'Info.plist'} from {len(swift_files)} Swift files")
