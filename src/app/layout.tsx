import type { CSSProperties, ReactNode } from "react";
import type { Metadata } from "next";
import { Figtree, Fraunces } from "next/font/google";
import "./globals.css";

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Veyra Dewlight · Cited RAG Shopper Assistant",
  description:
    "Portfolio RAG demo by Phong Nguyen: hybrid retrieval over a fictional skincare catalog with grounded citations and honest refusals.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${figtree.variable} ${fraunces.variable} h-full antialiased`}
    >
      <body
        className="min-h-full"
        style={
          {
            ["--font-body" as string]: "var(--font-figtree), sans-serif",
            ["--font-display" as string]: "var(--font-fraunces), serif",
          } as CSSProperties
        }
      >
        {children}
      </body>
    </html>
  );
}
