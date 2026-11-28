import "./globals.css";

export const metadata = {
  title: "Dchat",
  description: "Draw, share media, and connect on Dchat",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="bg-slate-950 text-white antialiased">{children}</body>
    </html>
  );
}