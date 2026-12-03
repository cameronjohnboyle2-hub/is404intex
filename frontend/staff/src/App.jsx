// Route dispatcher for the admin portal, field workspace, and compact phone app.
import React from "react";
import { useApp } from "./context.jsx";
import { AdminApp } from "./admin.jsx";
import { FieldApp } from "./field.jsx";
import { FieldPhone } from "./FieldPhone.jsx";

export default function App() {
  // Selects a frontend surface from the current pathname; server authorization remains authoritative.
  const { path } = useApp();
  if (path === "/staff/field-app" || path === "/staff/field-app/") return <FieldPhone />;
  return path.startsWith("/staff/field") ? <FieldApp /> : <AdminApp />;
}
