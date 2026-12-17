import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { App } from "./App";
import { prepareRecovery, setRecoveryBoot } from "./lib/passwordReset";
import { supabase } from "./lib/supabase";
import "./styles.css";

async function start() {
  if (supabase) {
    try {
      await prepareRecovery(
        {
          href: window.location.href,
          replace: (next) => window.history.replaceState(window.history.state, "", next),
        },
        supabase.auth,
      );
    } catch {
      setRecoveryBoot({ status: "invalid" });
      window.history.replaceState(window.history.state, "", `${window.location.origin}${window.location.pathname}#/pulihkan`);
    }
  }
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <HashRouter>
        <App />
      </HashRouter>
    </StrictMode>,
  );
}

void start();
