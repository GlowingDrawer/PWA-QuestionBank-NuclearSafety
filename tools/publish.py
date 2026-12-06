"""Publish app/ to the gh-pages branch (GitHub Pages, branch mode).

GitHub Pages reads the ROOT of the gh-pages branch, so app/* is committed at the
branch root. The branch is rebuilt from scratch each run to guarantee it mirrors
app/ exactly (no stale files left behind from earlier releases).

Usage:
    .venv\\Scripts\\python.exe tools\\publish.py            # sync + push
    .venv\\Scripts\\python.exe tools\\publish.py --no-push  # local branch only
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app"
BRANCH = "gh-pages"


def _find_git() -> str:
    """git on PATH, else the standard Windows install location."""
    found = shutil.which("git")
    if found:
        return found
    for candidate in (
        r"C:\Program Files\Git\cmd\git.exe",
        r"C:\Program Files (x86)\Git\cmd\git.exe",
        str(Path.home() / "AppData" / "Local" / "Programs" / "Git" / "cmd" / "git.exe"),
    ):
        if Path(candidate).exists():
            return candidate
    sys.exit("git executable not found; install Git or add it to PATH")


GIT = _find_git()


def git(*args: str, cwd: Path | None = None, check: bool = True) -> str:
    """Run a git command and return stdout. Raised errors carry git's stderr."""
    proc = subprocess.run(
        [GIT, *args], cwd=cwd or ROOT, capture_output=True, text=True,
        encoding="utf-8", errors="replace",
    )
    if check and proc.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed:\n{proc.stderr.strip()}")
    return proc.stdout.strip()


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--no-push", action="store_true", help="update local gh-pages only")
    args = ap.parse_args()

    if not (APP / "index.html").exists():
        sys.exit(f"app/index.html not found under {APP}")

    # Committer identity: reuse the main repo's config, else its last commit.
    name = git("config", "user.name", check=False)
    email = git("config", "user.email", check=False)
    if not (name and email):
        name, email = git("log", "-1", "--format=%an%x00%ae").split("\x00", 1)

    # Work on an orphan branch in a throwaway worktree so the main checkout is untouched.
    work = Path(tempfile.mkdtemp(prefix="qbank-publish-"))
    try:
        if git("branch", "--list", BRANCH):
            git("branch", "-D", BRANCH)
        git("worktree", "add", "--quiet", "--detach", str(work), "HEAD")
        try:
            git("rm", "-rf", "-q", ".", cwd=work)          # empty the tree
            for item in APP.iterdir():
                if item.name == "src":
                    continue  # modular frontend source; runtime uses bundled app.js & styles.css
                dest = work / item.name
                if item.is_dir():
                    shutil.copytree(item, dest)
                else:
                    shutil.copy2(item, dest)
            git("add", "-A", cwd=work)
            git("-c", f"user.name={name}", "-c", f"user.email={email}",
                "commit", "--quiet", "-m", f"Publish app/ ({git('rev-parse', '--short', 'HEAD')})",
                cwd=work)
            git("branch", "-f", BRANCH, "HEAD", cwd=work)  # HEAD here = the new commit
        finally:
            git("worktree", "remove", "--force", str(work), check=False)
        tree = git("ls-tree", "--name-only", BRANCH).splitlines()
        print(f"{BRANCH} rebuilt with {len(tree)} entries: {', '.join(tree)}")
        if args.no_push:
            print("local branch updated (not pushed)")
        else:
            out = git("push", "origin", f"+{BRANCH}:{BRANCH}")
            print(out or f"pushed {BRANCH} to origin")
            print("GitHub Pages updates within ~1 minute.")
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()
