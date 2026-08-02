import "./globals.css";

export const metadata = {
  title: "Diagnostics Reader",
  description: "ASE-technician auto diagnostics, one test at a time. Powered by Claude.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
