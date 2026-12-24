// First: lets the glass animate under Reduce Motion when the user chose "Always" (see motionPreference.ts).
import "./motionPreference";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { installAppearance } from "./appearance";
import { installMacWindow } from "./macWindow";
import "@fontsource-variable/inter/wght.css";
import "@fontsource/im-fell-english/400-italic.css";
import "./styles.css";
import "./glass.css";
// The Atelier frame loads last: it restyles the shared page head and column.
import "./atelier-frame.css";
// Screens ported from the prototype load after the frame, so they win over the old screen CSS (deleted in slice 9).
import "./atelier-today.css";
import "./atelier-rows.css";
import "./atelier-focus.css";
import "./atelier-projects.css";
import "./atelier-week.css";
import "./atelier-feed.css";
import "./atelier-inbox.css";
import "./atelier-ai-proposals.css";
import "./atelier-insights.css";
import "./atelier-ask-screen.css";
import "./atelier-settings-screen.css";

installAppearance();
installMacWindow();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
