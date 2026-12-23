import { installMacWindow } from "./macWindow";

afterEach(() => { sessionStorage.clear(); delete document.documentElement.dataset.window; });

test("the page is marked only when the Mac window says so", () => {
  installMacWindow("");
  expect(document.documentElement).not.toHaveAttribute("data-window");
  installMacWindow("?window=other");
  expect(document.documentElement).not.toHaveAttribute("data-window");
  installMacWindow("?window=mac");
  expect(document.documentElement).toHaveAttribute("data-window", "mac");
});

test("the mark survives a load without the query", () => {
  installMacWindow("?window=mac");
  delete document.documentElement.dataset.window;
  installMacWindow("");
  expect(document.documentElement).toHaveAttribute("data-window", "mac");
});
