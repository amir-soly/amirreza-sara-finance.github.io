#!/bin/bash
set -euo pipefail
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm
export ANDROID_USER_HOME="$HOME/.android"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
image='system-images;android-34;google_apis;x86_64'
sdkmanager --install 'emulator' "$image" >/dev/null
echo no | avdmanager create avd --force -n hamro -k "$image" --device pixel_5
if [ ! -f "$ANDROID_AVD_HOME/hamro.ini" ]; then
  avd_path=$(find "$HOME" -name hamro.ini -print -quit)
  test -n "$avd_path"
  export ANDROID_AVD_HOME="$(dirname "$avd_path")"
fi
emulator -list-avds | grep -Fx hamro
emulator -avd hamro -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader_indirect -camera-back none -camera-front none >/tmp/emulator.log 2>&1 &
runner=$!
trap 'adb emu kill || true' EXIT
sleep 5
kill -0 "$runner" || { tail -40 /tmp/emulator.log;exit 1; }
timeout 240 bash -c 'until adb shell getprop sys.boot_completed 2>/dev/null | grep -q 1; do sleep 3; done' || { tail -30 /tmp/emulator.log;exit 1; }
adb shell input keyevent 82
pkg=ir.amirsara.assistant.nativeapp
check_version(){
  adb shell dumpsys package "$pkg" > /tmp/pkg.txt
  grep -F "versionCode=$1 " /tmp/pkg.txt
  grep -F 'firstInstallTime=' /tmp/pkg.txt | head -1 > "/tmp/first$1"
  test -s "/tmp/first$1"
}
adb install downloads/AmirSara-1.2.0.apk
check_version 4
adb shell am start -W -n "$pkg/.MainActivity"
sleep 5
python3 checks/phone_ui.py old || echo "::warning::Could not select local-only profile"
adb install -r downloads/Hamro-1.3.0.apk
check_version 5
cmp /tmp/first4 /tmp/first5
adb shell am start -W -n "$pkg/.MainActivity"
sleep 7
adb shell pidof "$pkg"
adb shell pm list packages | grep -Fx "package:$pkg"
echo "Android 14 in-place update successful"
python3 checks/phone_ui.py new || echo "::warning::Could not verify notification via emulator UI"
