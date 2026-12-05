import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./auth";
import { AccountProvider } from "./account";
import { AppProvider } from "./components/app";
import { AppBoundary } from "./components/launch";
import { installErrorReporting, installUsage } from "./telemetry";
import "./design/system.css";

installErrorReporting();
installUsage();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppBoundary>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AuthProvider>
          <AccountProvider>
            <AppProvider>
              <App />
            </AppProvider>
          </AccountProvider>
        </AuthProvider>
      </BrowserRouter>
    </AppBoundary>
  </React.StrictMode>
);
