"""Run Clearway's generator the way its command line does.

The page never calls into the generator's internals. It builds the same
arguments a person would type after `python -m clearway.corpus.generate`,
hands them to `generate.main()`, and reads back the files that command
writes. Whatever the page shows is therefore what the command produces.
"""

import contextlib
import io
import json
import shutil
import sys
import tempfile
import time

from clearway.corpus import generate


def run(args_json: str) -> str:
    """Generate into a fresh directory and say where the files are."""
    out = tempfile.mkdtemp(prefix="clearway-")
    sys.argv = ["clearway.corpus.generate", *json.loads(args_json), "--out", out]
    log = io.StringIO()
    started = time.perf_counter()
    try:
        with contextlib.redirect_stdout(log):
            generate.main()
    except BaseException:
        shutil.rmtree(out, ignore_errors=True)
        raise
    return json.dumps(
        {"dir": out, "seconds": time.perf_counter() - started, "log": log.getvalue()}
    )


def cleanup(directory: str) -> None:
    shutil.rmtree(directory, ignore_errors=True)
