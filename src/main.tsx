import React from "react";
import ReactDOM from "react-dom/client";
import App from "@/app/App";
import { registerPhoneApp } from "@/lib/phone-app";
import { applyTheme } from "@/lib/theme";
import "@fontsource-variable/dm-sans/opsz.css";
import "@fontsource-variable/outfit/wght.css";
import "@fontsource/yellowtail/400.css";
import "@/styles/globals.css";

applyTheme();
registerPhoneApp();

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element not found in document");
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
