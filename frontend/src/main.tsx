// First: lets the glass animate under Reduce Motion when the user chose "Always" (see motionPreference.ts).
import "./motionPreference";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { installAppearance } from "./appearance";
import "@fontsource-variable/geist/wght.css";
import "./styles.css";
import "./glass.css";

installAppearance();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
