import { useEffect, useRef } from "react";
import { useAccount } from "wagmi";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { Navbar } from "./components/Navbar";
import { Footer } from "./components/Footer";
import { ScrollToTop } from "./components/ScrollToTop";
import { HomePage } from "./pages/HomePage";
import { SheetPage } from "./pages/SheetPage";
import { KeycapPage } from "./pages/KeycapPage";
import { IssuesPage } from "./pages/IssuesPage";
import { ProfilePage } from "./pages/ProfilePage";
import { TokenPage } from "./pages/TokenPage";
import { DocsPage } from "./pages/DocsPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { initExternalAnalytics, trackEvent, trackPageView } from "./lib/analytics";

const SCROLL_ROUTES = new Set(["/", "/docs", "/profile", "/token"]);

function AppShell() {
  const { pathname, search } = useLocation();
  const fitDesktop = !SCROLL_ROUTES.has(pathname.replace(/\/+$/, "") || "/");

  useEffect(() => {
    initExternalAnalytics();
  }, []);

  useEffect(() => {
    trackPageView(`${pathname}${search}`);
  }, [pathname, search]);

  const { isConnected } = useAccount();
  const wasConnected = useRef(isConnected);
  useEffect(() => {
    if (isConnected && !wasConnected.current) trackEvent("wallet_connect");
    wasConnected.current = isConnected;
  }, [isConnected]);
  return (
    <>
      <ScrollToTop />
      <div
        className={`flex min-h-screen flex-col bg-paper text-ink ${
          fitDesktop ? "lg:h-dvh lg:min-h-0 lg:overflow-hidden" : ""
        }`}
      >
        <Navbar />
        <main className={`flex-1 ${fitDesktop ? "lg:min-h-0 lg:overflow-hidden" : ""}`}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/sheet" element={<SheetPage />} />
            <Route path="/keycap" element={<KeycapPage />} />
            <Route path="/issues" element={<IssuesPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/token" element={<TokenPage />} />
            <Route path="/docs" element={<DocsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>
        <Footer className={fitDesktop ? "lg:hidden" : ""} />
      </div>
    </>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}

export default App;
