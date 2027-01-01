"""Turns the ANDROID_KEYSTORE_BASE64 secret back into the key file, for the build (usage: read-key.py out.p12).
Copes with line breaks or the script's heading copied along, and says what is wrong without showing any of it."""
import base64, os, re, sys

raw = re.sub(r"\s+", "", os.environ.get("KEYSTORE", ""))
start = raw.find("MII")   # every key made by make-key.sh starts like this
if start < 0:
    sys.exit("::error::ANDROID_KEYSTORE_BASE64 is not the key: it should start with MII. (%d characters were pasted.)" % len(raw))
text = re.match(r"[A-Za-z0-9+/]+", raw[start:]).group(0)
rest = raw[start + len(text):].lstrip("=")
data = base64.b64decode(text[: len(text) // 4 * 4] if len(text) % 4 == 1 else text + "=" * (-len(text) % 4))
want = int.from_bytes(data[2:4], "big") + 4   # the file states its own length in its first bytes
print("key: %d characters before it, %d of %d bytes, %d characters after it" % (start, len(data), want, len(rest)))
if len(data) < want:
    sys.exit("::error::ANDROID_KEYSTORE_BASE64 is cut short or has a stray character in it: %d of %d bytes are readable. Copy it again from keystore-base64.txt." % (len(data), want))
with open(sys.argv[1], "wb") as f:
    f.write(data[:want])
