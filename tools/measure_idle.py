"""Measure what BearPlans uses while it sits idle (standard library only, macOS).

    python3 tools/measure_idle.py                      # finds the running BearPlans.app
    python3 tools/measure_idle.py --pid 1234           # the app's main process
    python3 tools/measure_idle.py --match "My.app/Contents/MacOS/" --seconds 120 --json

It samples `ps` every 5 s and prints, for the shell, its pages, its helpers and the
Python service, the resident memory and CPU averaged over the samples. It only reads.

Memory that processes share is counted in each of them, so totals are an upper bound.
macOS's own CPU figure is already an average over up to the last minute: leave the app
alone for a minute before measuring.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import subprocess
import sys
import time
from typing import NamedTuple

INTERVAL = 5.0
# The main process runs from here; helpers run from Contents/Frameworks.
DEFAULT_MATCH = "BearPlans.app/Contents/MacOS/"
GROUPS = {
    "shell": "Shell",
    "pages": "Pages",
    "helpers": "GPU and helpers",
    "service": "Python service",
}
LINE = re.compile(r"\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+(?:\.\d+)?)\s+(\S.*)")


class Process(NamedTuple):
    pid: int
    ppid: int
    rss_kb: int
    cpu: float
    command: str


def parse_ps(text: str) -> dict[int, Process]:
    """Read `ps -o pid,ppid,rss,pcpu,command` output; the header and odd lines are skipped."""
    found = {}
    for line in text.splitlines():
        if match := LINE.fullmatch(line):
            pid, ppid, rss, cpu, command = match.groups()
            found[int(pid)] = Process(int(pid), int(ppid), int(rss), float(cpu), command.rstrip())
    return found


def find_main(processes: dict[int, Process], match: str, own_pid: int) -> int:
    """The one process whose command contains `match`, leaving out this tool and what started it."""
    skipped = set()
    pid = own_pid
    while pid in processes and pid not in skipped:
        skipped.add(pid)
        pid = processes[pid].ppid
    named = {
        p.pid for p in processes.values()
        if match in p.command and "--type=" not in p.command and p.pid not in skipped
    }
    mains = sorted(pid for pid in named if processes[pid].ppid not in named)
    if not mains:
        raise LookupError(f"No running process matches {match!r}. Start BearPlans, or pass --pid.")
    if len(mains) > 1:
        raise LookupError(f"Several processes match {match!r}: {', '.join(map(str, mains))}. Choose one with --pid.")
    return mains[0]


def group_processes(processes: dict[int, Process], main_pid: int) -> dict[str, list[Process]]:
    """Sort the main process and everything below it into GROUPS."""
    if main_pid not in processes:
        raise LookupError(f"Process {main_pid} is not running.")
    children: dict[int, list[Process]] = {}
    for process in processes.values():
        children.setdefault(process.ppid, []).append(process)
    groups: dict[str, list[Process]] = {name: [] for name in GROUPS}
    groups["shell"].append(processes[main_pid])
    waiting = list(children.get(main_pid, []))
    while waiting:
        process = waiting.pop()
        waiting.extend(children.get(process.pid, []))
        if "--type=renderer" in process.command:
            groups["pages"].append(process)
        elif "--type=" in process.command:
            groups["helpers"].append(process)
        else:
            # The launcher, the service, and anything they run.
            groups["service"].append(process)
    return groups


def summarise(samples: list[dict[str, list[Process]]]) -> dict[str, dict[str, float]]:
    """Average each group's summed memory and CPU; `processes` is the most seen at once."""
    rows = {}
    for name in GROUPS:
        seen = [sample[name] for sample in samples]
        rows[name] = {
            "processes": max(len(group) for group in seen),
            "memory_mb": sum(p.rss_kb for group in seen for p in group) / 1024 / len(samples),
            "cpu_percent": sum(p.cpu for group in seen for p in group) / len(samples),
        }
    rows["total"] = {
        "processes": max(sum(map(len, sample.values())) for sample in samples),
        "memory_mb": sum(row["memory_mb"] for row in rows.values()),
        "cpu_percent": sum(row["cpu_percent"] for row in rows.values()),
    }
    return {
        name: {**row, "memory_mb": round(row["memory_mb"], 1), "cpu_percent": round(row["cpu_percent"], 2)}
        for name, row in rows.items()
    }


def table(rows: dict[str, dict[str, float]]) -> str:
    lines = [f"{'':<16}{'processes':>10}{'memory MB':>11}{'CPU %':>8}"]
    for name, row in rows.items():
        label = GROUPS.get(name, "Total")
        lines.append(f"{label:<16}{row['processes']:>10}{row['memory_mb']:>11.1f}{row['cpu_percent']:>8.2f}")
    return "\n".join(lines)


def read_processes() -> dict[int, Process]:
    # -ww keeps long commands whole; the C locale keeps the decimal point.
    result = subprocess.run(
        ["ps", "-axww", "-o", "pid,ppid,rss,pcpu,command"],
        capture_output=True, text=True, errors="replace", check=True, env={**os.environ, "LC_ALL": "C"},
    )
    return parse_ps(result.stdout)


def duration(text: str) -> float:
    try:
        value = float(text)
    except ValueError:
        value = math.nan
    if not math.isfinite(value) or value < INTERVAL:
        raise argparse.ArgumentTypeError(f"must be a number of at least {INTERVAL:g}, the time between two samples")
    return value


def heading(pid: int, samples: int, seconds: float) -> str:
    return f"Process {pid}, {samples} {'sample' if samples == 1 else 'samples'} over {seconds:g} s"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Measure what BearPlans uses while idle.")
    target = parser.add_mutually_exclusive_group()
    target.add_argument("--pid", type=int, help="the app's main process id")
    target.add_argument("--match", default=DEFAULT_MATCH, help="text in the main process's command (default: %(default)s)")
    parser.add_argument("--seconds", type=duration, default=60.0, help="how long to measure, at least 5 (default: 60)")
    parser.add_argument("--json", action="store_true", help="print JSON instead of a table")
    args = parser.parse_args(argv)

    samples = []
    try:
        started = latest = time.monotonic()
        processes = read_processes()
        pid = args.pid if args.pid is not None else find_main(processes, args.match, os.getpid())
        samples.append(group_processes(processes, pid))
        for step in range(1, int(args.seconds // INTERVAL) + 1):
            time.sleep(max(0.0, started + step * INTERVAL - time.monotonic()))
            latest = time.monotonic()
            samples.append(group_processes(read_processes(), pid))
    except LookupError as error:
        print(error, file=sys.stderr)
        return 1

    rows = summarise(samples)
    seconds = round(latest - started, 1)  # what was sampled, which can differ from what was asked for
    if args.json:
        print(json.dumps({"pid": pid, "seconds": seconds, "samples": len(samples), "groups": rows}, indent=2))
    else:
        print(heading(pid, len(samples), seconds))
        print(table(rows))
    if not rows["service"]["processes"]:
        print("No service runs under this app. It may be showing one that was started elsewhere.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
