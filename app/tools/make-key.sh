#!/usr/bin/env bash
# Makes the app's upload key and prints what to paste where. Run it ONCE, in your own Google Cloud Shell or computer
# (needs Java's keytool, which Cloud Shell has). Never commit or share the files it makes.
set -euo pipefail
OUT="$HOME/boardgamesite-android-key"
if [ -e "$OUT" ]; then echo "$OUT already exists: a key was made before. Delete that folder only if you are sure it was never used."; exit 1; fi
umask 077; mkdir -p "$OUT"; cd "$OUT"
head -c 24 /dev/urandom | base64 | tr -d '/+=\n' > password.txt
keytool -genkeypair -keystore upload.p12 -storetype PKCS12 -storepass:file password.txt -alias upload \
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Pixel Art Games" 2>/dev/null
base64 < upload.p12 | tr -d '\n' > keystore-base64.txt
SHA1=$(keytool -list -v -keystore upload.p12 -storepass:file password.txt -alias upload 2>/dev/null | sed -n 's/.*SHA1: //p' | head -1)
SHA256=$(keytool -list -v -keystore upload.p12 -storepass:file password.txt -alias upload 2>/dev/null | sed -n 's/.*SHA256: //p' | head -1)
echo
echo "=== 1. GitHub secret ANDROID_KEYSTORE_BASE64 (one long line) ==="; cat keystore-base64.txt; echo
echo
echo "=== 2. GitHub secret ANDROID_KEYSTORE_PASSWORD ==="; cat password.txt; echo
echo
echo "=== 3. Fingerprints for Firebase (not secret) ==="; echo "SHA-1:   $SHA1"; echo "SHA-256: $SHA256"
echo
echo "Keep a private backup of the folder $OUT (the key and its password)."
