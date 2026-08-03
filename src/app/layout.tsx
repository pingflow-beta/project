import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { GlobalNotificationProvider } from "@/components/GlobalNotificationProvider";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "WhatsApp Bulk Message Sender & Marketing Software | PingFlow",
  description: "Send WhatsApp bulk messages for business securely. PingFlow is the ultimate WhatsApp marketing software with intelligent pacing, number protection, and analytics.",
  keywords: "whatsapp bulk messages, whatsapp bulk message sender, whatsapp marketing software, send bulk whatsapp messages, whatsapp for business, whatsapp automation, pingflow",
  authors: [{ name: 'PingFlow Team' }],
  openGraph: {
    title: 'WhatsApp Bulk Message Sender & Marketing Software | PingFlow',
    description: 'Send WhatsApp bulk messages for business securely. PingFlow is the ultimate WhatsApp marketing software with intelligent pacing, number protection, and analytics.',
    url: 'https://pingflow.in',
    siteName: 'PingFlow',
    images: [
      {
        url: 'https://www.image2url.com/r2/default/images/1785403287495-ebfbdbf2-5ae1-43a2-b22e-b1f169f0c358.png',
        width: 800,
        height: 600,
      }
    ],
    locale: 'en_IN',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'WhatsApp Bulk Message Sender & Marketing Software | PingFlow',
    description: 'Send WhatsApp bulk messages for business securely. PingFlow is the ultimate WhatsApp marketing software with intelligent pacing, number protection, and analytics.',
    images: ['https://www.image2url.com/r2/default/images/1785403287495-ebfbdbf2-5ae1-43a2-b22e-b1f169f0c358.png'],
  },
  icons: {
    icon: 'https://www.image2url.com/r2/default/images/1785403287495-ebfbdbf2-5ae1-43a2-b22e-b1f169f0c358.png',
    shortcut: 'https://www.image2url.com/r2/default/images/1785403287495-ebfbdbf2-5ae1-43a2-b22e-b1f169f0c358.png',
    apple: 'https://www.image2url.com/r2/default/images/1785403287495-ebfbdbf2-5ae1-43a2-b22e-b1f169f0c358.png',
  }
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${inter.variable} ${jetbrainsMono.variable} font-sans antialiased`}>
        <ClerkProvider
          signInUrl="/sign-in"
          signUpUrl="/sign-up"
          signInFallbackRedirectUrl="/dashboard"
          signUpFallbackRedirectUrl="/dashboard"
          afterSignOutUrl="/"
          appearance={{
            elements: {
              userButtonPopoverFooter: { display: "none" }
            }
          }}
        >
          <GlobalNotificationProvider>
            {children}
          </GlobalNotificationProvider>
        </ClerkProvider>
      </body>
    </html>
  );
}
