#!/usr/bin/env bash
set -euo pipefail

if ! command -v keytool >/dev/null 2>&1; then
  echo "Java keytool is required. Install a JDK and run this script again." >&2
  exit 1
fi

KEYSTORE_FILE="hyper-altahara-upload.jks"
BASE64_FILE="hyper-altahara-keystore.base64.txt"
KEY_ALIAS="hyper-altahara-release"

if [[ -e "$KEYSTORE_FILE" || -e "$BASE64_FILE" ]]; then
  echo "Signing files already exist. Move them to a safe backup before generating a new key." >&2
  exit 1
fi

read -rsp "Create keystore password (save it safely): " STORE_PASS
echo
read -rsp "Confirm keystore password: " STORE_PASS_CONFIRM
echo
if [[ "$STORE_PASS" != "$STORE_PASS_CONFIRM" || ${#STORE_PASS} -lt 8 ]]; then
  echo "Passwords do not match or are shorter than 8 characters." >&2
  exit 1
fi

read -rsp "Create key password (save it safely): " KEY_PASS
echo
read -rsp "Confirm key password: " KEY_PASS_CONFIRM
echo
if [[ "$KEY_PASS" != "$KEY_PASS_CONFIRM" || ${#KEY_PASS} -lt 8 ]]; then
  echo "Passwords do not match or are shorter than 8 characters." >&2
  exit 1
fi

keytool -genkeypair -v \
  -keystore "$KEYSTORE_FILE" \
  -storetype JKS \
  -alias "$KEY_ALIAS" \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=Hyper Altahara, O=Hyper Altahara, C=EG" \
  -storepass "$STORE_PASS" -keypass "$KEY_PASS"

base64 -w 0 "$KEYSTORE_FILE" > "$BASE64_FILE"
chmod 600 "$KEYSTORE_FILE" "$BASE64_FILE"

echo
echo "Keystore created. Keep BOTH files in a secure backup outside GitHub."
echo "GitHub Actions secret values:"
echo "KEY_ALIAS=$KEY_ALIAS"
echo "KEYSTORE_PASSWORD=(the keystore password you entered)"
echo "KEY_PASSWORD=(the key password you entered)"
echo "KEYSTORE_BASE64=the complete one-line contents of $BASE64_FILE"
echo "Never commit either generated file."
