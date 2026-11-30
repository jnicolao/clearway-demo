"""Hash everything one run of the generator writes.

Used twice: natively, to record the fixtures, and inside Pyodide by the test
suite. Page images are hashed after decoding, because PNG bytes depend on
the zlib build; label files are hashed exactly as written. The damage steps
are returned by name so a comparison can tell which chain a page went through.
"""

import contextlib
import hashlib
import io
import json
import os
import shutil
import sys
import tempfile

from PIL import Image

from clearway.corpus import generate


def hash_bundle(args: list[str]) -> dict:
    out = tempfile.mkdtemp(prefix="clearway-")
    sys.argv = ["clearway.corpus.generate", *args, "--out", out]
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            generate.main()
        (name,) = os.listdir(out)
        steps: list[str] = []
        files = {}
        for filename in sorted(os.listdir(os.path.join(out, name))):
            path = os.path.join(out, name, filename)
            if filename.endswith(".png"):
                image = Image.open(path).convert("RGB")
                digest = hashlib.sha256(image.tobytes()).hexdigest()
                files[filename] = f"{image.width}x{image.height}:{digest}"
                continue
            with open(path, "rb") as handle:
                data = handle.read()
            files[filename] = hashlib.sha256(data).hexdigest()
            steps = [step["name"] for step in json.loads(data).get("degradation", [])] or steps
        return {"steps": steps, "files": files}
    finally:
        shutil.rmtree(out, ignore_errors=True)


def hash_all(cases_json: str) -> str:
    return json.dumps([hash_bundle(args) for args in json.loads(cases_json)])


if __name__ == "__main__":
    import platform

    import PIL

    print(
        json.dumps(
            {
                "python": platform.python_version(),
                "pillow": PIL.__version__,
                "platform": f"{platform.system()} {platform.machine()}",
                "bundles": json.loads(hash_all(sys.stdin.read())),
            }
        )
    )
