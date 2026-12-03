// The staff frontend entry uses React DOM to mount the shared application provider and screens in the Vite-built page.
import React from "react";
import { createRoot } from "react-dom/client";
import { AppProvider } from "./context.jsx";
import App from "./App.jsx";
import "./styles.css";
import "./conflicts.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode><AppProvider><App /></AppProvider></React.StrictMode>,
);
