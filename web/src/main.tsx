import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { Demo } from "./components/Demo.tsx";
import { Group } from "./components/Group.tsx";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {location.pathname.startsWith("/group/") ? <Group code={location.pathname.slice(7)} /> : location.pathname === "/demo" ? <Demo /> : <App />}
  </StrictMode>,
);
