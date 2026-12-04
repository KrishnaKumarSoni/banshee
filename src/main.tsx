import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { startHorde } from "./horde/hordeClient";
import "./theme.css";
import "./styles.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing #root element");
}

createRoot(root).render(
  <StrictMode>
    <App startHorde={startHorde} />
  </StrictMode>,
);
