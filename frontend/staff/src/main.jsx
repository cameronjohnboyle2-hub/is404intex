// React/Vite browser entry: mount the shared provider and staff app into index.html.
import React from "react";
import { createRoot } from "react-dom/client";
import { AppProvider } from "./context.jsx";
import App from "./App.jsx";
import "./styles.css";
import "./conflicts.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode><AppProvider><App /></AppProvider></React.StrictMode>,
);
