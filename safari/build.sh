#!/bin/bash
# Builds safari/build/Stylus.app from dist-safari-mv2 and puts it in a zip.
#
# Optional environment variables:
#   SIGN_IDENTITY  name or hash of a certificate in the keychain: "Apple Development" of any
#                  Apple account, a free one included, or "Developer ID Application".
#                  The app is only signed ad hoc when this is absent.
#   NOTARY_KEY, NOTARY_KEY_ID, NOTARY_ISSUER_ID
#                  App Store Connect API key (path of the .p8 file, ID, issuer).
#                  Only possible with Developer ID, i.e. with a paid account.
set -euo pipefail
cd "$(dirname "$0")"

version=$(plutil -extract version raw -o - ../dist-safari-mv2/manifest.json)
app=build/Stylus.app
zip=build/Stylus-Safari-$version.zip
identity=${SIGN_IDENTITY:--}

rm -rf build/DerivedData "$app" build/*.zip
# Signing separately because Xcode wants an account to be signed in, even though
# this app has no entitlements that need a provisioning profile.
xcodebuild -project Stylus.xcodeproj -scheme Stylus -configuration Release \
  -destination 'generic/platform=macOS' -derivedDataPath build/DerivedData -quiet \
  MARKETING_VERSION="$version" CURRENT_PROJECT_VERSION="${BUILD_NUMBER:-1}" \
  ${APP_BUNDLE_ID:+APP_BUNDLE_ID="$APP_BUNDLE_ID"} \
  CODE_SIGNING_ALLOWED=NO build
ditto "build/DerivedData/Build/Products/Release/Stylus.app" "$app"

sign=(codesign --force --options runtime --entitlements Config/Sandbox.entitlements --sign "$identity")
[[ $identity == - ]] || sign+=(--timestamp)
"${sign[@]}" "$app/Contents/PlugIns/Stylus Extension.appex"
"${sign[@]}" "$app"
codesign --verify --deep --strict --verbose=2 "$app"

if [[ -n ${NOTARY_KEY:-} ]]; then
  ditto -c -k --keepParent "$app" build/notarize.zip
  xcrun notarytool submit build/notarize.zip --wait \
    --key "$NOTARY_KEY" --key-id "$NOTARY_KEY_ID" --issuer "$NOTARY_ISSUER_ID"
  xcrun stapler staple "$app"
  rm build/notarize.zip
fi

ditto -c -k --keepParent "$app" "$zip"
echo "Built safari/$zip"
