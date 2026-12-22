"""Shared helper for browser tests: choose an action from a row's "…" menu."""
import re


def row_action(page, row, item: str) -> None:
    row.hover()
    row.get_by_role("button", name=re.compile("^More actions for ")).click()
    page.get_by_role("menuitem", name=item, exact=True).click()
