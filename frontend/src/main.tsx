import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { installAppearance } from "./appearance";
import "@fontsource-variable/geist/wght.css";
import "./styles.css";

installAppearance();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
