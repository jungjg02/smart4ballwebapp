#!/bin/bash
# 스마트4구 client APK 빌드 (Gradle 없이 aapt2/d8 직접 사용)
# 필요: JDK 17, Android SDK platform-34 + build-tools 34.0.0
# 환경변수 JAVA_HOME, ANDROID_HOME 을 지정하세요.
set -e
cd "$(dirname "$0")"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$ANDROID_HOME/build-tools/34.0.0"
AJAR="$ANDROID_HOME/platforms/android-34/android.jar"
OUT=build
rm -rf "$OUT"; mkdir -p "$OUT/classes" "$OUT/dex"
"$BT/aapt2" compile --dir app/src/main/res -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$AJAR" \
  --manifest app/src/main/AndroidManifest.xml \
  -A app/src/main/assets \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code 1 --version-name 1.0 \
  "$OUT/res.zip"
javac -encoding UTF-8 -source 8 -target 8 -cp "$AJAR" -d "$OUT/classes" \
  app/src/main/java/com/jungjg/smart4ballclient/MainActivity.java
"$BT/d8" --lib "$AJAR" --min-api 24 --output "$OUT/dex" "$OUT/classes/com/jungjg/smart4ballclient/"*.class
cd "$OUT"
cp base.apk unsigned.apk
python3 -c "
import zipfile
z=zipfile.ZipFile('unsigned.apk','a',zipfile.ZIP_DEFLATED)
z.write('dex/classes.dex','classes.dex'); z.close()"
"$BT/zipalign" -f 4 unsigned.apk aligned.apk
if [ ! -f ../debug.keystore ]; then
  keytool -genkeypair -keystore ../debug.keystore -alias androiddebugkey \
    -storepass android -keypass android -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Android,C=US"
fi
"$BT/apksigner" sign --ks ../debug.keystore --ks-pass pass:android \
  --out ../smart4ball-client.apk aligned.apk
"$BT/apksigner" verify ../smart4ball-client.apk && echo BUILD_OK
ls -la ../smart4ball-client.apk
