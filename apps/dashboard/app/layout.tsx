// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import "./globals.css";
import type { ReactNode } from "react";

export const metadata = { title: "flowpilot — evals dashboard", robots: { index: false } };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <a className="brand" href="/">flowpilot</a>
          <nav>
            <a href="/">Models</a>
            <a href="/runs/">Runs</a>
            <a href="/incident/">Incident RCA</a>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
