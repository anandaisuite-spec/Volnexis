export const metadata = {
  title: 'Volnexis AI Chat',
};

export default function PopoutLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, padding: 0, overflow: 'hidden' }}>
        {children}
      </body>
    </html>
  );
}
