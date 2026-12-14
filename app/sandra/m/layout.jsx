export const metadata = {
  title: "SandraHub Mobile",
  description: "SandraHub Mobile — fitur versi HP S&D Sumatera",
  manifest: "/sandra-m/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "SandraHub" },
  icons: {
    icon: [{ url: "/sandra-icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/sandra-apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#F4F5F7",
};

export default function SandraMobileLayout({ children }) { return children; }
