// The staff React root chooses the admin or field application from the current path so both share one session provider.
import React from "react";
import { useApp } from "./context.jsx";
import { AdminApp } from "./admin.jsx";
import { FieldApp } from "./field.jsx";

// Choose the field or desktop staff screen using the shared current-path context.
export default function App() {
  const { path } = useApp();
  return path.startsWith("/staff/field") ? <FieldApp /> : <AdminApp />;
}
