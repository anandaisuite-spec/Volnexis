import './globals.css';
import { ThemeProvider } from '@/context/ThemeContext';
import { ScreenShareProvider } from '@/context/ScreenShareContext';
import { AuthProvider } from '@/context/AuthContext';
import { WebSocketProvider } from '@/context/WebSocketContext';
import { MarketDataProvider } from '@/context/MarketDataContext';
import Navbar from '@/components/Navbar';
import TickerTape from '@/components/TickerTape';

export const metadata = {
  title: 'Volnexis',
  description: 'AI-powered stock market trading assistant for NSE and BSE',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      {/* Extensions (Grammarly et al.) inject attributes on <body> before
          hydration; suppress the resulting mismatch warning. Applies one
          level deep only — children are still hydration-checked. */}
      <body suppressHydrationWarning>
        <AuthProvider>
          <ThemeProvider>
            <ScreenShareProvider>
              <WebSocketProvider>
                <MarketDataProvider>
                  <Navbar />
                  {/* <TickerTape /> */}
                  {children}
                </MarketDataProvider>
              </WebSocketProvider>
            </ScreenShareProvider>
          </ThemeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
