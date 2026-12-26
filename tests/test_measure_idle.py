"""tools/measure_idle.py: reading `ps` output and sorting processes, on canned output only."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

TOOL = Path(__file__).resolve().parents[1] / "tools" / "measure_idle.py"
spec = importlib.util.spec_from_file_location("measure_idle", TOOL)
measure_idle = importlib.util.module_from_spec(spec)
spec.loader.exec_module(measure_idle)

APP = "/Applications/BearPlans.app/Contents"
HELPER = f"{APP}/Frameworks/BearPlans Helper"
OPEN = f"""\
  PID  PPID    RSS  %CPU COMMAND
    1     0  20480   0.1 /sbin/launchd
  500     1 102400   1.0 {APP}/MacOS/BearPlans
  501   500  51200   0.5 {HELPER} (GPU).app/Contents/MacOS/BearPlans Helper (GPU) --type=gpu-process --lang=en
  502   500  25600   0.0 {HELPER}.app/Contents/MacOS/BearPlans Helper --type=utility --lang=en
  503   500 204800   3.5 {HELPER} (Renderer).app/Contents/MacOS/BearPlans Helper (Renderer) --type=renderer
  510   500  10240   0.0 /usr/bin/python3 launch.py --no-browser
  511   510  92160   0.4 /checkout/.venv/bin/python -m service
  900     1  40960   9.0 /usr/bin/python3 other.py
  950     1   2048   0.0 -zsh
  951   950   2048   0.0 /bin/zsh -c python3 tools/measure_idle.py --match {APP}/MacOS/
  952   951  15360   2.0 python3 tools/measure_idle.py --match {APP}/MacOS/
"""
CLOSED = "\n".join(line for line in OPEN.splitlines() if "renderer" not in line)


def pids(groups):
    return {name: sorted(p.pid for p in group) for name, group in groups.items()}


def test_parses_rows_and_skips_the_header_and_broken_lines():
    found = measure_idle.parse_ps(OPEN + "garbage\n\n  77 x 1 0.0 bad\n")
    assert len(found) == 11
    assert found[503] == (
        503, 500, 204800, 3.5, f"{HELPER} (Renderer).app/Contents/MacOS/BearPlans Helper (Renderer) --type=renderer",
    )


@pytest.mark.parametrize("match", [measure_idle.DEFAULT_MATCH, "BearPlans.app"])
def test_finds_the_app_and_not_this_tool_or_the_shell_that_ran_it(match):
    assert measure_idle.find_main(measure_idle.parse_ps(OPEN), match, 952) == 500


def test_no_match_and_several_matches_are_explained():
    processes = measure_idle.parse_ps(OPEN + f"  600     1 1024 0.0 {APP}/MacOS/BearPlans\n")
    with pytest.raises(LookupError, match="500, 600"):
        measure_idle.find_main(processes, measure_idle.DEFAULT_MATCH, 952)
    with pytest.raises(LookupError, match="No running process"):
        measure_idle.find_main(processes, "Nothing.app", 952)


def test_groups_the_app_and_leaves_other_processes_out():
    groups = measure_idle.group_processes(measure_idle.parse_ps(OPEN), 500)
    assert pids(groups) == {"shell": [500], "pages": [503], "helpers": [501, 502], "service": [510, 511]}


def test_a_closed_window_has_no_page_process():
    assert measure_idle.group_processes(measure_idle.parse_ps(CLOSED), 500)["pages"] == []


def test_averages_over_samples_including_ones_without_a_page():
    samples = [measure_idle.group_processes(measure_idle.parse_ps(text), 500) for text in (OPEN, CLOSED)]
    rows = measure_idle.summarise(samples)
    assert rows["shell"] == {"processes": 1, "memory_mb": 100.0, "cpu_percent": 1.0}
    assert rows["pages"] == {"processes": 1, "memory_mb": 100.0, "cpu_percent": 1.75}
    assert rows["helpers"] == {"processes": 2, "memory_mb": 75.0, "cpu_percent": 0.5}
    assert rows["service"] == {"processes": 2, "memory_mb": 100.0, "cpu_percent": 0.4}
    assert rows["total"] == {"processes": 6, "memory_mb": 375.0, "cpu_percent": 3.65}


@pytest.fixture
def sleeps(monkeypatch):
    """A clock that moves only when the tool sleeps; returns the sleeps."""
    slept = []
    monkeypatch.setattr(measure_idle, "time", SimpleNamespace(sleep=slept.append, monotonic=lambda: 1000.0 + sum(slept)))
    return slept


def test_samples_every_five_seconds_and_prints_a_table_or_json(sleeps, monkeypatch, capsys):
    monkeypatch.setattr(measure_idle, "read_processes", lambda: measure_idle.parse_ps(CLOSED))
    assert measure_idle.main(["--pid", "500", "--seconds", "20"]) == 0
    assert len(sleeps) == 4
    lines = capsys.readouterr().out.splitlines()
    assert lines[0] == "Process 500, 5 samples over 20 s"
    assert lines[3].split() == ["Pages", "0", "0.0", "0.00"]

    assert measure_idle.main(["--pid", "500", "--seconds", "20", "--json"]) == 0
    assert json.loads(capsys.readouterr().out)["groups"]["pages"]["processes"] == 0


def test_reports_the_time_sampled_and_not_the_time_asked_for(sleeps, monkeypatch, capsys):
    monkeypatch.setattr(measure_idle, "read_processes", lambda: measure_idle.parse_ps(OPEN))
    assert measure_idle.main(["--pid", "500", "--seconds", "12"]) == 0
    assert capsys.readouterr().out.splitlines()[0] == "Process 500, 3 samples over 10 s"
    assert measure_idle.main(["--pid", "500", "--seconds", "12", "--json"]) == 0
    result = json.loads(capsys.readouterr().out)
    assert (result["seconds"], result["samples"]) == (10, 3)


def test_a_late_last_sample_counts_in_the_time_sampled(monkeypatch, capsys):
    clock = [0.0]

    def sleep(seconds):
        clock[0] += seconds + 2.5  # The Mac was busy, or asleep.

    monkeypatch.setattr(measure_idle, "time", SimpleNamespace(sleep=sleep, monotonic=lambda: clock[0]))
    monkeypatch.setattr(measure_idle, "read_processes", lambda: measure_idle.parse_ps(OPEN))
    assert measure_idle.main(["--pid", "500", "--seconds", "5"]) == 0
    assert capsys.readouterr().out.splitlines()[0] == "Process 500, 2 samples over 7.5 s"


def test_one_sample_is_singular():
    assert measure_idle.heading(500, 1, 0) == "Process 500, 1 sample over 0 s"


@pytest.mark.parametrize("seconds", ["3", "4.9", "0", "-5", "nan", "inf", "soon"])
def test_rejects_a_time_too_short_for_two_samples(seconds, capsys):
    with pytest.raises(SystemExit) as stopped:
        measure_idle.main(["--pid", "500", f"--seconds={seconds}"])
    assert stopped.value.code == 2
    assert "--seconds: must be a number of at least 5" in capsys.readouterr().err


def test_reports_an_app_that_is_not_running(monkeypatch, capsys):
    monkeypatch.setattr(measure_idle, "read_processes", lambda: measure_idle.parse_ps(CLOSED))
    assert measure_idle.main(["--pid", "4242"]) == 1
    assert "4242" in capsys.readouterr().err
