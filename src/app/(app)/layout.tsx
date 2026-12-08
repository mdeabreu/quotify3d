import type { ReactNode } from 'react'

import { AdminBar } from '@/components/AdminBar'
import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import { LivePreviewListener } from '@/components/LivePreviewListener'
import { Providers } from '@/providers'
import { InitTheme } from '@/providers/Theme/InitTheme'
import { DEFAULT_BRANDING, getFaviconURL, resolveBranding } from '@/utilities/branding'
import { getCachedGlobal } from '@/utilities/getGlobals'
import { isGoogleTagManagerContainerId } from '@/utilities/googleAnalytics'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import { draftMode } from 'next/headers'
import Script from 'next/script'
import React from 'react'
import './globals.css'

/* const { SITE_NAME, TWITTER_CREATOR, TWITTER_SITE } = process.env
const baseUrl = process.env.NEXT_PUBLIC_VERCEL_URL
  ? `https://${process.env.NEXT_PUBLIC_VERCEL_URL}`
  : 'http://localhost:3000'
const twitterCreator = TWITTER_CREATOR ? ensureStartsWith(TWITTER_CREATOR, '@') : undefined
const twitterSite = TWITTER_SITE ? ensureStartsWith(TWITTER_SITE, 'https://') : undefined
 */
/* export const metadata = {
  metadataBase: new URL(baseUrl),
  robots: {
    follow: true,
    index: true,
  },
  title: {
    default: SITE_NAME,
    template: `%s | ${SITE_NAME}`,
  },
  ...(twitterCreator &&
    twitterSite && {
      twitter: {
        card: 'summary_large_image',
        creator: twitterCreator,
        site: twitterSite,
      },
    }),
} */

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { isEnabled: draft } = await draftMode()
  const siteSettings = await getCachedGlobal('siteSettings', 1)()
  const googleAnalytics = siteSettings.googleAnalytics
  const containerId = googleAnalytics?.containerId
  const faviconURL = getFaviconURL(resolveBranding(siteSettings).logo)
  const placeholder =
    typeof siteSettings.quoteProductPlaceholder === 'object' &&
    siteSettings.quoteProductPlaceholder?.url
      ? siteSettings.quoteProductPlaceholder.url
      : DEFAULT_BRANDING.quoteProductPlaceholder

  return (
    <html
      className={[GeistSans.variable, GeistMono.variable].filter(Boolean).join(' ')}
      lang="en"
      suppressHydrationWarning
    >
      <head>
        <InitTheme />
        <link href={faviconURL} rel="icon" />
      </head>
      <body>
        <Providers quoteProductPlaceholder={placeholder}>
          <AdminBar />
          {draft ? <LivePreviewListener /> : null}

          <Header />
          <main>{children}</main>
          <Footer />
        </Providers>
        {!draft && googleAnalytics?.enabled && isGoogleTagManagerContainerId(containerId) ? (
          <>
            <Script id="google-analytics">
              {`window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());`}
            </Script>
            <Script src={`https://www.googletagmanager.com/gtm.js?id=${containerId}`} />
          </>
        ) : null}
      </body>
    </html>
  )
}
