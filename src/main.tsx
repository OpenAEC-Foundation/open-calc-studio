import { uiText } from '@/i18n/uiText';
import { blueprintTheme } from './utils/blueprintTheme';
import { localStore } from '@/utils/browserStorage';
import { Buffer } from 'buffer';
(window as any).Buffer = Buffer;
(globalThis as any).Buffer = Buffer;

// Apply saved theme synchronously before first render to prevent flash
try {
  const saved = localStore.getItem("ocs-theme");
  document.documentElement.setAttribute("data-theme", blueprintTheme(saved || "light"));
  document.documentElement.setAttribute("data-oa-theme", blueprintTheme(saved || "light"));
} catch { /* ignore */ }

// Bewaarde interface-zoom meteen toepassen, zodat de app niet eerst op
// 100% verschijnt en daarna verspringt.
import { applyUiZoom, loadUiZoom } from "./services/system/uiZoom";
void applyUiZoom(loadUiZoom());

// Past het venster niet op het scherm (bv. een kleine laptop), dan maximaliseren.
import { fitWindowToScreen } from "./services/system/fitWindow";
void fitWindowToScreen();

import React from "react";
import ReactDOM from "react-dom/client";
import "./i18n/config";
import App from "./App";
import { CompanionWindow } from "./components/layout/CompanionWindow";
import { PLATFORM_BUILD } from "./services/buildFlags";
import { installSiteAppTools } from "./services/mcp/siteAppTools";
import { loadOwnLibraries } from "./services/pricing/ownLibraries";
import { loadOwnPrices } from "./services/pricing/ownPrices";
const companionId = new URLSearchParams(window.location.search).get("companion");

// The assistant of the site operates the application through this interface: platform build only.
if (PLATFORM_BUILD) installSiteAppTools();

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 40, color: '#eaeaea', background: '#1a1a2e', height: '100vh' }}>
          <h1 style={{ color: '#e94560', marginBottom: 16 }}>{uiText("error.title", "An error occurred")}</h1>
          <pre style={{ fontSize: 12, color: '#a0a0a0', whiteSpace: 'pre-wrap' }}>
            {this.state.error?.message}
          </pre>
          <button
            style={{
              marginTop: 20, padding: '8px 16px', background: '#3b82f6',
              color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer',
            }}
            onClick={() => window.location.reload()}
          >
            {uiText("error.reload", "Reload application")}</button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Production: disable context menu and browser dev shortcuts
if (import.meta.env.PROD && '__TAURI_INTERNALS__' in window) {
  document.addEventListener("contextmenu", (e) => e.preventDefault());

  document.addEventListener("keydown", (e) => {
    if (e.key === "F12") { e.preventDefault(); return; }
    if (e.ctrlKey && e.shiftKey && e.key === "I") { e.preventDefault(); return; }
    if (e.ctrlKey && e.shiftKey && e.key === "J") { e.preventDefault(); return; }
    if (e.ctrlKey && e.shiftKey && e.key === "C") { e.preventDefault(); return; }
    if (e.ctrlKey && e.key === "u") { e.preventDefault(); return; }
  });
}

// Own price libraries (issue #104) and own prices are read in the background;
// the library list fills in when they arrive.
if (!companionId) { void loadOwnLibraries(); void loadOwnPrices(); }

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      {companionId ? <CompanionWindow id={companionId} /> : <App />}
    </ErrorBoundary>
  </React.StrictMode>,
);
