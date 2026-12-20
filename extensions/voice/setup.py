#!/usr/bin/env python3
"""Voice control: sets up what the speech recogniser needs, in the data folder of the extension (it stays over updates):

  <dir>/venv/            a Python environment with the package `vosk`
  <dir>/models/<name>/   the speech model (a ZIP from alphacephei.com, checked against the size and the MD5 of its model list)

Run by the API part (api.js) when something is missing. Reports go to stdout, one JSON object per line:
  {"event":"step","step":"venv"}   {"event":"step","step":"vosk"}   {"event":"step","step":"model","done":123,"total":456}
  {"event":"done"}   or   {"event":"error","code":"..."}
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import urllib.request
import zipfile

VOSK = "vosk==0.3.45"


def emit(**event):
    sys.stdout.write(json.dumps(event, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def fail(code):
    emit(event="error", code=code)
    sys.exit(1)


def run(command, step):
    emit(event="step", step=step)
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode != 0:
        tail = (result.stderr or result.stdout or "").strip().splitlines()
        fail(f"{step}: {tail[-1][:160] if tail else 'failed'}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", required=True)
    parser.add_argument("--name", required=True, help="name of the model (and of its folder)")
    parser.add_argument("--url", required=True)
    parser.add_argument("--size", type=int, required=True)
    parser.add_argument("--md5", required=True)
    args = parser.parse_args()

    if not args.url.startswith("https://alphacephei.com/vosk/models/") or "/" in args.name or ".." in args.name:
        fail("not an allowed model address")
    os.makedirs(args.dir, exist_ok=True)
    venv = os.path.join(args.dir, "venv")
    python = os.path.join(venv, "bin", "python")

    if not os.path.exists(python):
        run([sys.executable, "-m", "venv", venv], "venv")
    have = subprocess.run([python, "-c", "import vosk"], capture_output=True).returncode == 0
    if not have:
        run([python, "-m", "pip", "install", "--no-cache-dir", "--disable-pip-version-check", VOSK], "vosk")

    models = os.path.join(args.dir, "models")
    target = os.path.join(models, args.name)
    if not os.path.isdir(target):
        os.makedirs(models, exist_ok=True)
        archive = os.path.join(models, args.name + ".zip.part")
        digest = hashlib.md5()
        done = 0
        emit(event="step", step="model", done=0, total=args.size)
        try:
            with urllib.request.urlopen(args.url, timeout=60) as response, open(archive, "wb") as out:
                while True:
                    block = response.read(256 * 1024)
                    if not block:
                        break
                    done += len(block)
                    if done > args.size * 1.05:
                        fail("the model is larger than expected")
                    digest.update(block)
                    out.write(block)
                    emit(event="step", step="model", done=done, total=args.size)
        except OSError as error:
            fail(f"model download: {error}")
        if done != args.size or digest.hexdigest() != args.md5:
            os.remove(archive)
            fail("the downloaded model is not the expected file")
        emit(event="step", step="unpack")
        temp = os.path.join(models, args.name + ".new")
        shutil.rmtree(temp, ignore_errors=True)
        with zipfile.ZipFile(archive) as zf:
            for member in zf.namelist():
                # (only below the folder of the model: no absolute names, no ..)
                if member.startswith("/") or ".." in member.split("/"):
                    fail("the model has unexpected file names")
            zf.extractall(temp)
        os.remove(archive)
        inner = os.path.join(temp, args.name)
        shutil.move(inner if os.path.isdir(inner) else temp, target)
        shutil.rmtree(temp, ignore_errors=True)
    emit(event="done")


if __name__ == "__main__":
    main()
