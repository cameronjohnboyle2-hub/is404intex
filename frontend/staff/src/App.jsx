import React from "react";
import { useApp } from "./context.jsx";
import { AdminApp } from "./admin.jsx";
import { FieldApp } from "./field.jsx";

export default function App() {
  const { path } = useApp();
  return path.startsWith("/staff/field") ? <FieldApp /> : <AdminApp />;
}
