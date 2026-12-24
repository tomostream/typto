import React from "react";
import ReactDOM from "react-dom/client";
import { WagmiProvider } from "wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RainbowKitProvider, lightTheme } from "@rainbow-me/rainbowkit";
import "@rainbow-me/rainbowkit/styles.css";
import "./index.css";
import { wagmiConfig } from "./lib/wagmi";
import { ToastProvider } from "./context/ToastContext";
import { TyptoStoreProvider } from "./context/TyptoStore";
import { App } from "./App";

const queryClient = new QueryClient();

const monochromeTheme = lightTheme({
  accentColor: "#0A0A0A",
  accentColorForeground: "#FFFFFF",
  borderRadius: "none",
  fontStack: "system",
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider theme={monochromeTheme} modalSize="compact">
          <ToastProvider>
            <TyptoStoreProvider>
              <App />
            </TyptoStoreProvider>
          </ToastProvider>
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  </React.StrictMode>
);

