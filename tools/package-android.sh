#!/usr/bin/env bash
# Builds dist/recuva-android.apk, for phones (arm64, arm) and for emulators (x86-64).
#
# It needs the Android SDK and NDK, a JDK and rustup, and no Gradle. Set KEYSTORE and KEYSTORE_PASS
# to sign with a key of your own. Without them it makes a new key, and Android then takes the
# next version only after this one is uninstalled.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk=${ANDROID_HOME:?set ANDROID_HOME}
ndk=${ANDROID_NDK_LATEST_HOME:-${ANDROID_NDK_HOME:?set ANDROID_NDK_HOME}}
tools=$(ls -d "$sdk"/build-tools/* | sort -V | tail -1)
jar=$(ls -d "$sdk"/platforms/android-3[4-9]*/android.jar | sort -V | head -1)
clang=$(ls -d "$ndk"/toolchains/llvm/prebuilt/*/bin)
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
IFS=. read -r a b c <<< "$version"
out=target/android
rm -rf $out && mkdir -p $out/{classes,lib/arm64-v8a,lib/armeabi-v7a,lib/x86_64} dist

build() { # Rust's target, clang's, Android's folder
  rustup target add "$1" >/dev/null
  local key; key=$(tr 'a-z-' 'A-Z_' <<< "$1")
  env "CARGO_TARGET_${key}_LINKER=$clang/$2-clang" RUSTFLAGS="-C link-arg=-Wl,-z,max-page-size=16384" cargo build --release --target "$1"
  # Android runs a program only from the folder of an app's libraries, so it has to look like one.
  cp "target/$1/release/recuva" "$out/lib/$3/librecuva.so"
}
build aarch64-linux-android aarch64-linux-android29 arm64-v8a
build armv7-linux-androideabi armv7a-linux-androideabi29 armeabi-v7a
build x86_64-linux-android x86_64-linux-android29 x86_64

"$tools/aapt2" compile --dir android/res -o $out/res.zip
"$tools/aapt2" link -o $out/base.apk -I "$jar" --manifest android/AndroidManifest.xml --min-sdk-version 29 --target-sdk-version 34 \
  --version-name "$version" --version-code $((a * 10000 + b * 100 + c)) $out/res.zip
javac -nowarn --release 11 -classpath "$jar" -d $out/classes $(find android/src -name '*.java')
"$tools/d8" --release --min-api 29 --lib "$jar" --output $out $(find $out/classes -name '*.class')
(cd $out && zip -q base.apk classes.dex && zip -q -r base.apk lib)
"$tools/zipalign" -f -p 4 $out/base.apk $out/aligned.apk
if [ -z "${KEYSTORE:-}" ]; then
  KEYSTORE=$out/key.p12 KEYSTORE_PASS=$(openssl rand -hex 16)
  keytool -genkeypair -keystore $KEYSTORE -storetype PKCS12 -storepass "$KEYSTORE_PASS" -alias recuva -keyalg EC -validity 10000 -dname "CN=Recuva, O=Velofy" 2>/dev/null
fi
export KEYSTORE_PASS
"$tools/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS --out dist/recuva-android.apk $out/aligned.apk
"$tools/apksigner" verify --print-certs dist/recuva-android.apk
rm -f dist/*.idsig
ls -l dist/recuva-android.apk
